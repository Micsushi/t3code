import { threadKey } from "@t3tools/client-runtime/state/entities";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useSyncExternalStore } from "react";
import { msg } from "gt-react";

import { toastManager } from "../components/ui/toast";
import { m } from "../i18n/messages";
import { getReadAloudText } from "../lib/readAloudText";
import { readPrimaryEnvironmentId } from "../state/environments";
import { loadReadAloudDefaults, loadSystemSpeech } from "./readAloudDefaults";
import { readReadAloudOverrides, resolveReadAloudPreferences } from "./readAloudPreferences";

type Phase = "preparing" | "playing" | "paused";
type Playback = {
  id: string;
  thread: ScopedThreadRef | null;
  abort: AbortController;
  context: AudioContext | null;
  native: boolean;
  started: boolean;
  phase: Phase;
  resume: (() => void) | undefined;
};

let playback: Playback | null = null;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function publish() {
  for (const listener of listeners) listener();
}

export function useReadAloudPhase(id: string) {
  return useSyncExternalStore(
    subscribe,
    () => (playback?.id === id ? playback.phase : null),
    () => null,
  );
}

export function useReadAloudBusy(enabled: boolean) {
  return useSyncExternalStore(
    subscribe,
    () => enabled && playback !== null,
    () => false,
  );
}

export function stopThreadReadAloud(key: string) {
  if (playback?.thread && threadKey(playback.thread) === key) stopReadAloud();
}

export function stopReadAloud(id?: string) {
  const current = playback;
  if (!current || (id !== undefined && current.id !== id)) return;
  playback = null;
  current.abort.abort();
  if (current.native) {
    window.speechSynthesis.cancel();
    window.speechSynthesis.resume();
  }
  void current.context?.close().catch(() => {});
  publish();
}

export function toggleReadAloudPause(id: string) {
  const current = playback;
  if (!current || current.id !== id) return;
  if (current.phase === "paused") {
    current.phase = current.started ? "playing" : "preparing";
    if (current.native) window.speechSynthesis.resume();
    void current.context?.resume().catch(() => {});
    current.resume?.();
  } else {
    current.phase = "paused";
    if (current.native) window.speechSynthesis.pause();
    void current.context?.suspend().catch(() => {});
  }
  publish();
}

function markPlaying(current: Playback) {
  if (current.started) return;
  current.started = true;
  current.phase = "playing";
  publish();
}

async function waitUntilResumed(current: Playback) {
  const { signal } = current.abort;
  if (current.phase === "paused" && !signal.aborted) {
    await new Promise<void>((resolve) => {
      const finish = () => {
        current.resume = undefined;
        signal.removeEventListener("abort", finish);
        resolve();
      };
      current.resume = finish;
      signal.addEventListener("abort", finish, { once: true });
    });
  }
  signal.throwIfAborted();
}

function chunkReadAloudText(text: string): string[] {
  const chunks: string[] = [];
  for (const paragraph of text.split(/\n\s*\n/u)) {
    for (const piece of paragraph.match(/[^.!?]+(?:[.!?]+|$)|[.!?]+/gu) ?? []) {
      let remainder = piece.trim();
      while (remainder.length > 300) {
        const space = remainder.lastIndexOf(" ", 300);
        const cut = space > 0 ? space : 300;
        chunks.push(remainder.slice(0, cut));
        remainder = remainder.slice(cut).trimStart();
      }
      if (remainder) chunks.push(remainder);
    }
  }
  return chunks;
}

function playBuffer(current: Playback, context: AudioContext, buffer: AudioBuffer) {
  return new Promise<void>((resolve) => {
    const { signal } = current.abort;
    const source = context.createBufferSource();
    const finish = () => {
      signal.removeEventListener("abort", finish);
      source.disconnect();
      resolve();
    };
    source.buffer = buffer;
    source.connect(context.destination);
    signal.addEventListener("abort", finish, { once: true });
    source.onended = finish;
    source.start();
    markPlaying(current);
  });
}

export function localReadAloudVoices(): SpeechSynthesisVoice[] {
  return window.speechSynthesis?.getVoices().filter((voice) => voice.localService) ?? [];
}

function waitForLocalVoices(signal: AbortSignal): Promise<SpeechSynthesisVoice[]> {
  const synth = window.speechSynthesis;
  const voices = localReadAloudVoices();
  if (!synth || voices.length > 0 || signal.aborted) return Promise.resolve(voices);
  return new Promise((resolve) => {
    const finish = () => {
      window.clearTimeout(timer);
      synth.removeEventListener("voiceschanged", finish);
      signal.removeEventListener("abort", finish);
      resolve(localReadAloudVoices());
    };
    const timer = window.setTimeout(finish, 1000);
    synth.addEventListener("voiceschanged", finish, { once: true });
    signal.addEventListener("abort", finish, { once: true });
  });
}

function speakNative(current: Playback, text: string, voice: SpeechSynthesisVoice, speed: number) {
  return new Promise<void>((resolve, reject) => {
    const synth = window.speechSynthesis;
    const utterance = new SpeechSynthesisUtterance(text);
    const { signal } = current.abort;
    const finish = () => {
      signal.removeEventListener("abort", finish);
      resolve();
    };
    utterance.voice = voice;
    utterance.rate = speed;
    utterance.onend = finish;
    utterance.onerror = (event) => {
      signal.removeEventListener("abort", finish);
      reject(new Error(event.error));
    };
    signal.addEventListener("abort", finish, { once: true });
    current.native = true;
    synth.speak(utterance);
    markPlaying(current);
  });
}

async function playResponse(current: Playback, text: string) {
  const { signal } = current.abort;
  const host = current.thread?.environmentId ?? null;
  const overrides = readReadAloudOverrides();
  const defaults = await loadReadAloudDefaults(signal, readPrimaryEnvironmentId() ?? host);
  const preferences = resolveReadAloudPreferences(defaults, overrides);
  const voice = preferences.engine === "native-os" ? preferences.voice : null;
  const chunks = chunkReadAloudText(text);
  const synthesize = async (chunk: string) => {
    const { synthesizeReadAloudChunk } = await import("./readAloudKokoro");
    return synthesizeReadAloudChunk(chunk, preferences.voice, preferences.speed, signal);
  };
  const context = current.context;
  let next =
    preferences.engine === "kokoro" && context && chunks[0]
      ? synthesize(chunks[0]).catch(() => null)
      : null;
  for (const [index, chunk] of chunks.entries()) {
    await waitUntilResumed(current);
    if (next && context) {
      const wav = await next;
      signal.throwIfAborted();
      const audio = wav
        ? await context.decodeAudioData(await wav.arrayBuffer()).catch(() => null)
        : null;
      if (audio) {
        const upcoming = chunks[index + 1];
        next = upcoming ? synthesize(upcoming).catch(() => null) : null;
        await waitUntilResumed(current);
        await playBuffer(current, context, audio);
        continue;
      }
      next = null;
    }

    const voices = localReadAloudVoices();
    const selected = voices.find(({ name, voiceURI }) => voice === name || voice === voiceURI);
    if (!selected && (voice !== null || voices.length === 0) && context) {
      const result = await loadSystemSpeech(
        host,
        { text: chunk, voice, speed: preferences.speed },
        signal,
      );
      signal.throwIfAborted();
      if (result) {
        const bytes = Uint8Array.from(atob(result.audioBase64), (character) =>
          character.charCodeAt(0),
        );
        const audio = await context.decodeAudioData(bytes.buffer);
        await waitUntilResumed(current);
        await playBuffer(current, context, audio);
        continue;
      }
    }
    const available = voices.length > 0 ? voices : await waitForLocalVoices(signal);
    const fallback =
      selected ??
      available.find(({ name, voiceURI }) => voice === name || voice === voiceURI) ??
      available.find((candidate) => candidate.default) ??
      available[0];
    if (!fallback) throw new Error("No local system voice is available");
    await waitUntilResumed(current);
    await speakNative(current, chunk, fallback, preferences.speed);
  }
}

export function startReadAloud(
  id: string,
  markdown: string,
  thread: ScopedThreadRef | null,
  automatic = false,
) {
  if (
    automatic &&
    (playback || (!window.desktopBridge && !navigator.userActivation?.hasBeenActive))
  ) {
    return;
  }
  const text = getReadAloudText(markdown);
  if (!text) {
    if (!automatic) toastManager.add({ title: m(msg("This response has no text to read aloud.")) });
    return;
  }
  stopReadAloud();
  let context: AudioContext | null = null;
  if (typeof AudioContext !== "undefined") {
    try {
      context = new AudioContext();
      void context.resume().catch(() => {});
    } catch {
      // The browser may still have a local system voice without Web Audio.
    }
  }
  const current: Playback = {
    id,
    thread,
    context,
    abort: new AbortController(),
    phase: "preparing",
    started: false,
    native: false,
    resume: undefined,
  };
  playback = current;
  publish();
  void playResponse(current, text)
    .catch(() => {
      if (!current.abort.signal.aborted) {
        toastManager.add({ type: "error", title: m(msg("Could not read this response aloud.")) });
      }
    })
    .finally(() => {
      if (playback === current) stopReadAloud();
    });
}
