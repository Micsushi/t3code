import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  AuthFilesystemReadScope,
  AuthOrchestrationReadScope,
  AuthSessionId,
  EnvironmentHttpApi,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServer from "effect/http/HttpServer";
import * as HttpApi from "effect/http-api/HttpApi";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as AuthHttp from "../auth/http.ts";
import { readFlapstackPreferences } from "./flapstackPreferences.ts";
import { readAloudHttpApiLayer } from "./readAloudHttp.ts";

const api = HttpApi.make("environment").add(EnvironmentHttpApi.groups.readAloud);
const mockAuth = Layer.mock(EnvironmentAuth.EnvironmentAuth)({
  authenticateHttpRequest: (request) => {
    const credential = request.headers.authorization;
    if (credential !== "Bearer full" && credential !== "Bearer reader") {
      return Effect.fail(new EnvironmentAuth.ServerAuthInvalidCredentialError({}));
    }
    return Effect.succeed({
      sessionId: AuthSessionId.make("read-aloud-test"),
      subject: "test",
      method: "bearer-access-token" as const,
      scopes:
        credential === "Bearer full" ? [AuthFilesystemReadScope] : [AuthOrchestrationReadScope],
    });
  },
});

it.effect("imports only authenticated, filesystem-scoped read-aloud preferences", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const profile = yield* fs.makeTempDirectoryScoped({ prefix: "t3-read-aloud-" });
    const file = path.join(profile, "voice-settings.json");
    yield* fs.writeFileString(
      file,
      JSON.stringify({
        ttsAdapterId: "kokoro",
        voiceByTtsAdapterId: { kokoro: "af_bella", "native-os": "Other voice" },
        voiceId: "af_heart",
        rate: 2,
        whisperCppBinPath: "private-host-path",
      }),
    );
    const dependencies = Layer.mergeAll(
      NodeServices.layer,
      Layer.succeed(HostProcess.Environment, { FLAPSTACK_CONFIG_DIR: profile }),
    );
    const { handler, dispose } = HttpRouter.toWebHandler(
      HttpApiBuilder.layer(api).pipe(
        Layer.provide(readAloudHttpApiLayer.pipe(Layer.provide(dependencies))),
        Layer.provide(AuthHttp.layerAuthenticatedAuth),
        Layer.provide(mockAuth),
        Layer.provide(HttpServer.layerServices),
      ),
      { disableLogger: true },
    );
    yield* Effect.addFinalizer(() => Effect.promise(dispose));
    const requestContext = yield* Layer.build(dependencies);
    const get = (authorization: string) =>
      Effect.promise(() =>
        handler(
          new Request("http://localhost/api/read-aloud/preferences", {
            headers: { authorization },
          }),
          requestContext,
        ),
      );

    expect((yield* get("Bearer guest-link")).status).toBe(401);
    expect((yield* get("Bearer reader")).status).toBe(403);
    const response = yield* get("Bearer full");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(yield* Effect.promise(() => response.json())).toEqual({
      engine: "kokoro",
      voice: "af_bella",
      speed: 2,
    });

    yield* fs.writeFileString(file, "not JSON");
    const malformed = yield* get("Bearer full");
    expect(malformed.status).toBe(200);
    expect(yield* Effect.promise(() => malformed.json())).toBeNull();
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect("checks stable before installed Preview, preserving the legacy voice when needed", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const home = yield* fs.makeTempDirectoryScoped({ prefix: "t3-flapstack-home-" });
    const preview = path.join(home, ".flapstack", "installed", "Flapstack Preview", "data");
    const stable = path.join(home, "AppData", "Roaming", "Flapstack", "data");
    yield* fs.makeDirectory(preview, { recursive: true });
    yield* fs.writeFileString(path.join(preview, "voice-settings.json"), '{"rate":2}');
    const read = readFlapstackPreferences().pipe(
      Effect.provideService(HostProcess.Platform, "win32"),
      Effect.provideService(HostProcess.HomeDirectory, home),
      Effect.provideService(HostProcess.Environment, {}),
    );
    expect(yield* read).toEqual({ engine: "kokoro", voice: null, speed: 2 });

    yield* fs.makeDirectory(stable, { recursive: true });
    yield* fs.writeFileString(path.join(stable, "voice-settings.json"), "{");
    expect(yield* read).toEqual({ engine: "kokoro", voice: null, speed: 2 });
    yield* fs.writeFileString(
      path.join(stable, "voice-settings.json"),
      JSON.stringify({
        ttsAdapterId: "native-os",
        voiceByTtsAdapterId: { "native-os": null },
        voiceId: "Legacy native voice",
        rate: 4,
      }),
    );
    expect(yield* read).toEqual({ engine: "native-os", voice: "Legacy native voice", speed: 3 });
  }).pipe(Effect.provide(NodeServices.layer)),
);
