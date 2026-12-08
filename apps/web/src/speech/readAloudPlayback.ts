import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useSyncExternalStore } from "react";
import { msg } from "gt-react";

import { toastManager } from "../components/ui/toast";
import { m } from "../i18n/messages";
import { getReadAloudText } from "../lib/readAloudText";
import { readPrimaryEnvironmentId } from "../state/environments";
import { loadReadAloudDefaults, loadSystemSpeech } from "./readAloudDefaults";
import {
  readReadAloudOverrides,
  resolveReadAloudPreferences,
  saveReadAloudOverrides,
} from "./readAloudPreferences";

type Phase = "preparing" | "playing" | "paused";
type Playback = {
  id: string;
  thread: ScopedThreadRef | null;
  automatic: boolean;
  abort: AbortController;
  context: AudioContext | null;
  native: boolean;
  started: boolean;
  phase: Phase;
  resume: (() => void) | undefined;
  speed: number | null;
  audio: BufferedPlayback | null;
};

type BufferedPlayback = {
  baseSpeed: number;
  position: number;
  duration: number;
  source: { node: AudioBufferSourceNode; start: number; end: number; interrupt: () => void } | null;
};

let playback: Playback | null = null;
const savedPositions = new Map<string, number>();
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function publish() {
  for (const listener of listeners) listener();
  publishProgress();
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

const emptyProgress = { position: 0, duration: 0, speed: null as number | null };
let progress = emptyProgress;
const progressListeners = new Set<() => void>();
let progressTimer: number | undefined;

function subscribeProgress(listener: () => void) {
  progressListeners.add(listener);
  progressTimer ??= window.setInterval(publishProgress, 250);
  return () => {
    progressListeners.delete(listener);
    if (progressListeners.size === 0) {
      window.clearInterval(progressTimer);
      progressTimer = undefined;
    }
  };
}

function readPosition(current: Playback): number {
  const audio = current.audio;
  if (!audio) return 0;
  const source = audio.source;
  if (!source || !current.context) return audio.position;
  return Math.min(
    source.end,
    audio.position + (current.context.currentTime - source.start) * source.node.playbackRate.value,
  );
}

function publishProgress() {
  const position = playback ? readPosition(playback) : 0;
  const duration = playback?.audio?.duration ?? 0;
  const speed = playback?.speed ?? null;
  if (position === progress.position && duration === progress.duration && speed === progress.speed)
    return;
  progress = { position, duration, speed };
  for (const listener of progressListeners) listener();
}

export function useReadAloudProgress(id: string) {
  return useSyncExternalStore(
    subscribeProgress,
    () => (playback?.id === id ? progress : emptyProgress),
    () => emptyProgress,
  );
}

export function seekReadAloud(id: string, position: number) {
  const current = playback;
  if (current?.id !== id || !current.audio) return;
  current.audio.position = Math.max(0, Math.min(current.audio.duration, position));
  current.audio.source?.interrupt();
  publishProgress();
}

export function setReadAloudSpeed(id: string, speed: number) {
  const current = playback;
  if (current?.id !== id) return;
  const audio = current.audio;
  const source = audio?.source;
  if (audio && source && current.context) {
    audio.position = readPosition(current);
    source.start = current.context.currentTime;
    source.node.playbackRate.value = speed / audio.baseSpeed;
  }
  current.speed = speed;
  saveReadAloudOverrides((overrides) => ({ ...overrides, speed }));
  publishProgress();
}

function positionKey(id: string, thread: ScopedThreadRef) {
  return JSON.stringify([scopedThreadKey(thread), id]);
}

export function stopThreadReadAloud(key: string, automaticOnly = false) {
  if (
    playback?.thread &&
    scopedThreadKey(playback.thread) === key &&
    (!automaticOnly || playback.automatic)
  ) {
    endReadAloud(playback.id, true);
  }
}

export function stopReadAloud(id: string) {
  endReadAloud(id);
}

function endReadAloud(id: string, rememberPosition = false) {
  const current = playback;
  if (!current || current.id !== id) return;
  if (current.thread) {
    const key = positionKey(current.id, current.thread);
    savedPositions.delete(key);
    const position = readPosition(current);
    if (rememberPosition && current.audio && position > 0) {
      if (savedPositions.size >= 50) savedPositions.delete(savedPositions.keys().next().value!);
      savedPositions.set(key, position * current.audio.baseSpeed);
    }
  }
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

function playBuffer(
  current: Playback,
  context: AudioContext,
  audio: BufferedPlayback,
  buffer: AudioBuffer,
  start: number,
) {
  return new Promise<void>((resolve) => {
    const { signal } = current.abort;
    const source = context.createBufferSource();
    const end = start + buffer.duration;
    const finish = () => {
      signal.removeEventListener("abort", interrupt);
      source.onended = null;
      source.disconnect();
      audio.source = null;
      resolve();
    };
    const interrupt = () => {
      source.stop();
      finish();
    };
    source.buffer = buffer;
    source.playbackRate.value = (current.speed ?? audio.baseSpeed) / audio.baseSpeed;
    source.connect(context.destination);
    signal.addEventListener("abort", interrupt, { once: true });
    source.onended = () => {
      audio.position = end;
      finish();
    };
    audio.source = { node: source, start: context.currentTime, end, interrupt };
    source.start(0, audio.position - start);
    markPlaying(current);
    publishProgress();
  });
}

async function playBuffered(
  current: Playback,
  context: AudioContext,
  chunks: readonly string[],
  baseSpeed: number,
  synthesize: (chunk: string, index: number) => Promise<ArrayBuffer>,
) {
  const { signal } = current.abort;
  const savedPosition =
    current.thread && !current.automatic
      ? savedPositions.get(positionKey(current.id, current.thread))
      : undefined;
  const audio: BufferedPlayback = {
    baseSpeed,
    position: (savedPosition ?? 0) / baseSpeed,
    duration: 0,
    source: null,
  };
  current.audio = audio;
  const buffers: { buffer: AudioBuffer; start: number; end: number }[] = [];
  const prepare = (chunk: string, index: number) =>
    synthesize(chunk, index)
      .then((data) => context.decodeAudioData(data))
      .then(
        (value): PromiseSettledResult<AudioBuffer> => ({ status: "fulfilled", value }),
        (reason: unknown): PromiseSettledResult<AudioBuffer> => ({ status: "rejected", reason }),
      );
  let next = chunks[0] ? prepare(chunks[0], 0) : undefined;
  for (const [index] of chunks.entries()) {
    const pending = await next;
    signal.throwIfAborted();
    if (pending?.status === "rejected") throw pending.reason;
    if (!pending) return;
    const buffer = pending.value;
    const start = audio.duration;
    audio.duration += buffer.duration;
    buffers.push({ buffer, start, end: audio.duration });
    publishProgress();

    const upcoming = chunks[index + 1];
    next = upcoming ? prepare(upcoming, index + 1) : undefined;
    for (;;) {
      await waitUntilResumed(current);
      const segment = buffers.find(({ end }) => end > audio.position);
      if (!segment) break;
      await playBuffer(current, context, audio, segment.buffer, segment.start);
    }
  }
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
  signal.throwIfAborted();
  const preferences = resolveReadAloudPreferences(defaults, overrides);
  current.speed ??= preferences.speed;
  const baseSpeed = current.speed;
  publishProgress();
  const chunks = chunkReadAloudText(text);
  const context = current.context;
  if (preferences.engine === "kokoro") {
    try {
      if (!context) throw new Error("Web Audio is unavailable");
      const { synthesizeReadAloudChunk } = await import("./readAloudKokoro");
      await playBuffered(current, context, chunks, baseSpeed, (chunk) =>
        synthesizeReadAloudChunk(chunk, preferences.voice, baseSpeed, signal).then((wav) =>
          wav.arrayBuffer(),
        ),
      );
    } catch (error) {
      if (!signal.aborted) {
        toastManager.add({
          type: "error",
          title: m(msg("Could not play Kokoro speech. Check that its voice files are installed.")),
          ...(error instanceof Error && { description: error.message }),
        });
      }
    }
    return;
  }

  const voice = preferences.voice;
  const voices = localReadAloudVoices();
  const selected = voices.find(({ name, voiceURI }) => voice === name || voice === voiceURI);
  const first = chunks[0];
  if (
    !current.automatic &&
    !selected &&
    (voice !== null || voices.length === 0) &&
    context &&
    first
  ) {
    const synthesize = (text: string) =>
      loadSystemSpeech(
        host ?? readPrimaryEnvironmentId(),
        { text, voice, speed: baseSpeed },
        signal,
      );
    const firstAudio = await synthesize(first);
    signal.throwIfAborted();
    if (firstAudio) {
      await playBuffered(current, context, chunks, baseSpeed, async (chunk, index) => {
        const result = index === 0 ? firstAudio : await synthesize(chunk);
        if (!result) throw new Error("System speech audio is unavailable");
        return Uint8Array.from(atob(result.audioBase64), (character) => character.charCodeAt(0))
          .buffer;
      });
      return;
    }
  }

  const available = voices.length > 0 ? voices : await waitForLocalVoices(signal);
  const localVoice =
    selected ??
    available.find(({ name, voiceURI }) => voice === name || voice === voiceURI) ??
    available.find((candidate) => candidate.default) ??
    available[0];
  if (!localVoice) throw new Error("No local system voice is available");
  for (const chunk of chunks) {
    await waitUntilResumed(current);
    await speakNative(current, chunk, localVoice, current.speed ?? baseSpeed);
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
    (playback ||
      document.visibilityState === "hidden" ||
      (!window.desktopBridge && !navigator.userActivation?.hasBeenActive))
  ) {
    return;
  }
  const text = getReadAloudText(markdown);
  if (!text) {
    if (!automatic) toastManager.add({ title: m(msg("This response has no text to read aloud.")) });
    return;
  }
  if (playback) endReadAloud(playback.id, true);
  let context: AudioContext | null = null;
  if (typeof AudioContext !== "undefined") {
    try {
      context = new AudioContext({ sampleRate: 24_000 });
      void context.resume().catch(() => {});
    } catch {
      // The browser may still have a local system voice without Web Audio.
    }
  }
  const current: Playback = {
    id,
    thread,
    automatic,
    context,
    abort: new AbortController(),
    phase: "preparing",
    started: false,
    native: false,
    resume: undefined,
    speed: null,
    audio: null,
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
      if (playback === current) endReadAloud(id);
    });
}
