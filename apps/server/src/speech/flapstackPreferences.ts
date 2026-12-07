import type { EnvironmentReadAloudPreferences } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

const MAX_SETTINGS_BYTES = 64 * 1024;
const FILE_NAME = "voice-settings.json";
const decodeVoiceSettings = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      ttsAdapterId: Schema.optionalKey(Schema.Unknown),
      voiceByTtsAdapterId: Schema.optionalKey(Schema.Unknown),
      voiceId: Schema.optionalKey(Schema.Unknown),
      rate: Schema.optionalKey(Schema.Unknown),
    }),
  ),
);
const decodeAdapterVoices = Schema.decodeUnknownOption(
  Schema.Struct({
    kokoro: Schema.optionalKey(Schema.Unknown),
    "native-os": Schema.optionalKey(Schema.Unknown),
  }),
);

const readPreferences = Effect.fn("FlapstackPreferences.readFile")(function* (filePath: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const file = yield* fileSystem.open(filePath, { flag: "r" });
  const bytes = yield* file.readAlloc(MAX_SETTINGS_BYTES + 1);
  if (Option.isNone(bytes) || bytes.value.length > MAX_SETTINGS_BYTES) return null;

  const decoded = decodeVoiceSettings(new TextDecoder().decode(bytes.value));
  if (Option.isNone(decoded)) return null;
  const settings = decoded.value;
  const engine = settings.ttsAdapterId === "native-os" ? "native-os" : "kokoro";
  const voices = Option.getOrUndefined(decodeAdapterVoices(settings.voiceByTtsAdapterId));
  const adapterVoice = voices?.[engine];
  const selectedVoice = typeof adapterVoice === "string" ? adapterVoice : settings.voiceId;
  const voice = typeof selectedVoice === "string" ? selectedVoice.trim() : "";
  return {
    engine,
    voice: voice.length > 0 && voice.length <= 256 && !/[\p{Cc}\p{Cf}]/u.test(voice) ? voice : null,
    speed:
      typeof settings.rate === "number" && Number.isFinite(settings.rate)
        ? Math.max(0.5, Math.min(3, settings.rate))
        : 1,
  } satisfies EnvironmentReadAloudPreferences;
});

export const readFlapstackPreferences = Effect.fn("FlapstackPreferences.read")(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const platform = yield* HostProcess.Platform;
  const home = yield* HostProcess.HomeDirectory;
  const environment = yield* HostProcess.Environment;
  const override = environment.FLAPSTACK_CONFIG_DIR?.trim();
  const configRoot =
    platform === "win32"
      ? environment.APPDATA || path.join(home, "AppData", "Roaming")
      : platform === "darwin"
        ? path.join(home, "Library", "Application Support")
        : environment.XDG_CONFIG_HOME || path.join(home, ".config");
  const roots =
    platform === "win32" ? [path.join(home, ".flapstack", "installed"), configRoot] : [configRoot];
  const candidates = override
    ? [path.join(override, FILE_NAME)]
    : ["Flapstack", "Flapstack Preview"].flatMap((profile) =>
        roots.map((root) => path.join(root, profile, "data", FILE_NAME)),
      );

  for (const candidate of candidates) {
    const stat = yield* fileSystem.stat(candidate).pipe(Effect.option);
    if (Option.isNone(stat) || stat.value.type !== "File") continue;
    const preferences = yield* readPreferences(candidate).pipe(
      Effect.scoped,
      Effect.orElseSucceed(() => null),
    );
    if (preferences !== null) return preferences;
  }
  return null;
});
