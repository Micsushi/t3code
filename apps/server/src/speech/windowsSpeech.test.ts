import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { AuthFilesystemReadScope, AuthSessionId, EnvironmentHttpApi } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServer from "effect/http/HttpServer";
import * as HttpApi from "effect/http-api/HttpApi";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as AuthHttp from "../auth/http.ts";
import { readAloudHttpApiLayer } from "./readAloudHttp.ts";

it.effect("passes a bounded, authorized Windows speech request to PowerShell on stdin", () =>
  Effect.gen(function* () {
    const payload = {
      text: "Voice says 'hello' and reads 日本語.",
      voice: "A voice with 'quotes'",
      speed: 3,
    };
    const auth = Layer.mock(EnvironmentAuth.EnvironmentAuth)({
      authenticateHttpRequest: (request) =>
        Effect.succeed({
          sessionId: AuthSessionId.make("system-speech-test"),
          subject: "test",
          method: "bearer-access-token" as const,
          scopes:
            request.headers.authorization === "Bearer file-reader" ? [AuthFilesystemReadScope] : [],
        }),
    });
    let launches = 0;
    const audioBase64 = Buffer.from("RIFF0000WAVE").toString("base64");
    const spawner = Layer.mock(ChildProcessSpawner.ChildProcessSpawner)({
      string: Effect.fnUntraced(function* (command) {
        launches += 1;
        if (command._tag !== "StandardCommand") {
          return yield* Effect.die("Expected a standard command.");
        }
        const stdin = command.options.stdin;
        if (typeof stdin !== "object" || !("channel" in stdin)) {
          return yield* Effect.die("Expected a standard command with piped stdin.");
        }
        expect(command.options.shell).toBe(false);
        expect(command.command).toMatch(/^[A-Z]:[\\/].*powershell\.exe$/i);
        expect(command.args.slice(0, 3)).toEqual([
          "-NoProfile",
          "-NonInteractive",
          "-EncodedCommand",
        ]);
        const encodedProgram = command.args[3];
        if (typeof encodedProgram !== "string") {
          return yield* Effect.die("Expected the fixed PowerShell program.");
        }
        const program = Buffer.from(encodedProgram, "base64").toString("utf16le");
        expect(program).not.toContain(payload.text);
        expect(program).not.toContain(payload.voice);
        const request = yield* stdin.pipe(Stream.decodeText, Stream.mkString);
        expect(JSON.parse(request)).toEqual({ text: payload.text, voice: payload.voice, rate: 10 });
        return audioBase64;
      }),
    });
    const dependencies = Layer.mergeAll(
      NodeServices.layer,
      Layer.succeed(HostProcess.Environment, { SystemRoot: String.raw`C:\Windows` }),
      Layer.succeed(HostProcess.Platform, "win32"),
      spawner,
    );
    const api = HttpApi.make("environment").add(EnvironmentHttpApi.groups.readAloud);
    const { handler, dispose } = HttpRouter.toWebHandler(
      HttpApiBuilder.layer(api).pipe(
        Layer.provide(readAloudHttpApiLayer.pipe(Layer.provide(dependencies))),
        Layer.provide(AuthHttp.layerAuthenticatedAuth),
        Layer.provide(auth),
        Layer.provide(HttpServer.layerServices),
      ),
      { disableLogger: true },
    );
    yield* Effect.addFinalizer(() => Effect.promise(dispose));
    const context = yield* Layer.build(NodeServices.layer);
    const post = (token: string, body: unknown) =>
      Effect.promise(() =>
        handler(
          new Request("http://localhost/api/read-aloud/system-speech", {
            method: "POST",
            headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
          context,
        ),
      );

    expect((yield* post("narrow", payload)).status).toBe(403);
    for (const body of [
      { ...payload, text: "a".repeat(301) },
      { ...payload, voice: "a".repeat(257) },
      { ...payload, speed: 3.1 },
    ]) {
      expect((yield* post("file-reader", body)).status).toBe(400);
    }
    expect(launches).toBe(0);
    const response = yield* post("file-reader", payload);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(yield* Effect.promise(() => response.json())).toEqual({ audioBase64 });
    expect(launches).toBe(1);
  }),
);
