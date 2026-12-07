import { AuthFilesystemReadScope, EnvironmentHttpApi } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Semaphore from "effect/Semaphore";
import * as HttpEffect from "effect/http/HttpEffect";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";

import {
  annotateEnvironmentRequest,
  failEnvironmentInvalidRequest,
  requireEnvironmentScope,
} from "../auth/http.ts";
import { readFlapstackPreferences } from "./flapstackPreferences.ts";
import { synthesizeWindowsSpeech } from "./windowsSpeech.ts";

const guard = Effect.fnUntraced(function* (endpoint: string) {
  yield* annotateEnvironmentRequest(endpoint);
  yield* HttpEffect.appendPreResponseHandler((_request, response) =>
    Effect.succeed(HttpServerResponse.setHeader(response, "cache-control", "no-store")),
  );
  yield* requireEnvironmentScope(AuthFilesystemReadScope);
});

export const readAloudHttpApiLayer = HttpApiBuilder.group(
  EnvironmentHttpApi,
  "readAloud",
  Effect.fnUntraced(function* (handlers) {
    const speechSlot = yield* Semaphore.make(1);
    return handlers
      .handle(
        "preferences",
        Effect.fn("environment.readAloud.preferences")(function* (args) {
          yield* guard(args.endpoint.name);
          return yield* readFlapstackPreferences();
        }),
      )
      .handle(
        "systemSpeech",
        Effect.fn("environment.readAloud.systemSpeech")(function* (args) {
          yield* guard(args.endpoint.name);
          const result = yield* synthesizeWindowsSpeech(args.payload).pipe(
            speechSlot.withPermitsIfAvailable(1),
            Effect.interruptible,
          );
          if (Option.isNone(result)) return yield* failEnvironmentInvalidRequest("speech_busy");
          return result.value;
        }),
      );
  }),
);
