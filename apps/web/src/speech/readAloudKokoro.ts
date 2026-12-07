export interface KokoroRequest {
  readonly id: number;
  readonly text: string;
  readonly voice: string | null;
  readonly speed: number;
}

export type KokoroResult = { id: number; audio: Blob } | { id: number; error: string };

let worker: Worker | undefined;
let nextId = 0;
const pending = new Map<
  number,
  { resolve: (audio: Blob) => void; reject: (error: Error) => void }
>();

function resetWorker(current: Worker, error: Error) {
  if (worker !== current) return;
  current.terminate();
  worker = undefined;
  for (const request of pending.values()) request.reject(error);
  pending.clear();
}

function getWorker() {
  if (worker) return worker;

  const created = new Worker(new URL("./readAloudKokoro.worker.ts", import.meta.url), {
    type: "module",
  });
  created.addEventListener("message", ({ data }: MessageEvent<KokoroResult>) => {
    const request = pending.get(data.id);
    pending.delete(data.id);
    if ("audio" in data) request?.resolve(data.audio);
    else request?.reject(new Error(data.error));
  });
  const onFailure = () => {
    resetWorker(created, new Error("Could not run the Kokoro speech worker."));
  };
  created.addEventListener("error", onFailure);
  created.addEventListener("messageerror", onFailure);
  worker = created;
  return created;
}

export async function synthesizeReadAloudChunk(
  text: string,
  voice: string | null,
  speed: number,
  signal: AbortSignal,
): Promise<Blob> {
  signal.throwIfAborted();
  const current = getWorker();
  const id = ++nextId;
  const result = Promise.withResolvers<Blob>();
  pending.set(id, result);
  const abort = () => resetWorker(current, new Error("Speech synthesis was stopped."));
  const timer = window.setTimeout(
    () => resetWorker(current, new Error("Kokoro synthesis timed out.")),
    90_000,
  );
  signal.addEventListener("abort", abort, { once: true });
  try {
    current.postMessage({ id, text, voice, speed } satisfies KokoroRequest, []);
    return await result.promise;
  } finally {
    pending.delete(id);
    window.clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}
