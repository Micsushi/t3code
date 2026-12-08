import { env, KokoroTTS } from "kokoro-js";

import type { KokoroRequest, KokoroResult } from "./readAloudKokoro";

const MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";
const DEFAULT_VOICE = "af_heart";
const CACHE_PATH = "/build/kokoro-v1.0/";
const MODEL_PREFIXES = [`/models/${MODEL_ID}/`, `https://huggingface.co/${MODEL_ID}/resolve/main/`];

// Kokoro hardcodes its voice URL. Route only its assets to the staged client files.
const fetchAsset = self.fetch.bind(self);
self.fetch = (input, init) => {
  const prefix = typeof input === "string" && MODEL_PREFIXES.find((p) => input.startsWith(p));
  return fetchAsset(
    prefix && typeof input === "string" ? `${CACHE_PATH}${input.slice(prefix.length)}` : input,
    init,
  );
};
env.wasmPaths = {
  wasm: new URL(`${CACHE_PATH}ort-wasm-simd-threaded.jsep.wasm`, self.location.origin).href,
};

let model: KokoroTTS | undefined;
let queue = Promise.resolve();

function reply(result: KokoroResult) {
  self.postMessage(result, { transfer: [] });
}

self.addEventListener("message", ({ data }: MessageEvent<KokoroRequest>) => {
  queue = queue.then(async () => {
    const { id, text, voice, speed } = data;
    try {
      model ??= await KokoroTTS.from_pretrained(MODEL_ID, { dtype: "q8", device: "wasm" });
      if (voice && !Object.hasOwn(model.voices, voice)) throw new Error("Unknown Kokoro voice.");
      const selectedVoice = (voice ?? DEFAULT_VOICE) as keyof KokoroTTS["voices"];
      const audio = await model.generate(text, { voice: selectedVoice, speed });
      reply({ id, audio: audio.toBlob() });
    } catch (error) {
      reply({ id, error: error instanceof Error ? error.message : String(error) });
    }
  });
});
