import { env, KokoroTTS } from "kokoro-js";

import type { KokoroRequest, KokoroResult } from "./readAloudKokoro";

const MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";
const DEFAULT_VOICE = "af_heart";

// Keep the bundled ONNX glue under the desktop script policy while fetching its binary.
const wasmPrefix = env.wasmPaths;
if (typeof wasmPrefix === "string") {
  env.wasmPaths = { wasm: `${wasmPrefix}ort-wasm-simd-threaded.jsep.wasm` };
}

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
      const selectedVoice =
        voice && Object.hasOwn(model.voices, voice)
          ? (voice as keyof KokoroTTS["voices"])
          : DEFAULT_VOICE;
      const audio = await model.generate(text, { voice: selectedVoice, speed });
      reply({ id, audio: audio.toBlob() });
    } catch (error) {
      reply({ id, error: error instanceof Error ? error.message : String(error) });
    }
  });
});
