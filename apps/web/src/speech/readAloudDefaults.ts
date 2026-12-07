import { EnvironmentRegistry } from "@t3tools/client-runtime/connection";
import { executeConnectedEnvironmentHttpRequest } from "@t3tools/client-runtime/state/environmentHttpAuth";
import type { EnvironmentId, EnvironmentReadAloudPreferences } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { AtomRegistry } from "effect/reactivity";

import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { readPrimaryEnvironmentId } from "../state/environments";

export function loadReadAloudDefaults(
  signal: AbortSignal,
  environmentId: EnvironmentId | null = readPrimaryEnvironmentId(),
): Promise<EnvironmentReadAloudPreferences> {
  return requestReadAloud(environmentId, signal, {
    method: "GET",
    url: (urls) => urls.preferences(),
    request: ({ client, headers }) => client.preferences({ headers }),
    timeoutMs: 2500,
  });
}

export function loadSystemSpeech(
  environmentId: EnvironmentId | null,
  payload: { text: string; voice: string | null; speed: number },
  signal: AbortSignal,
) {
  return requestReadAloud<{ readonly audioBase64: string } | null>(environmentId, signal, {
    method: "POST",
    url: (urls) => urls.systemSpeech(),
    request: ({ client, headers }) => client.systemSpeech({ headers, payload }),
    timeoutMs: 12_000,
  });
}

type ReadAloudRequest<A> = Parameters<
  typeof executeConnectedEnvironmentHttpRequest<"readAloud", A, unknown, never>
>[0];

function requestReadAloud<A>(
  environmentId: EnvironmentId | null,
  signal: AbortSignal,
  input: Omit<ReadAloudRequest<A>, "group">,
): Promise<A | null> {
  if (environmentId === null) return Promise.resolve(null);
  const request = Effect.flatMap(EnvironmentRegistry.EnvironmentRegistry, (registry) =>
    registry.run(
      environmentId,
      executeConnectedEnvironmentHttpRequest({ ...input, group: "readAloud" }),
    ),
  );
  return Effect.runPromise(
    AtomRegistry.getResult(appAtomRegistry, connectionAtomRuntime).pipe(
      Effect.flatMap((context) => Effect.provide(request, context)),
    ),
    { signal },
  ).catch(() => null);
}
