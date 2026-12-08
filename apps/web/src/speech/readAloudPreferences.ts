import * as Schema from "effect/Schema";

import {
  readLocalStorageValue,
  useLocalStorage,
  writeLocalStorageValue,
} from "../hooks/useLocalStorage";

export const READ_ALOUD_VOICES = [
  ["af_heart", "Heart"],
  ["af_bella", "Bella"],
  ["af_nicole", "Nicole"],
  ["am_adam", "Adam"],
  ["am_michael", "Michael"],
  ["bf_emma", "Emma"],
  ["bm_george", "George"],
] as const;

export const READ_ALOUD_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3];

const engineSchema = Schema.Literals(["kokoro", "native-os"]);
const voiceSchema = Schema.NullOr(Schema.String);
const overridesSchema = Schema.Struct({
  engine: Schema.optionalKey(engineSchema),
  voice: Schema.optionalKey(voiceSchema),
  voices: Schema.optionalKey(
    Schema.Struct({
      kokoro: Schema.optionalKey(voiceSchema),
      "native-os": Schema.optionalKey(voiceSchema),
    }),
  ),
  speed: Schema.optionalKey(Schema.Number.check(Schema.isBetween({ minimum: 0.5, maximum: 3 }))),
});
const storageKey = "t3code:read-aloud-preferences";
type Overrides = typeof overridesSchema.Type;
export type ReadAloudEngine = typeof engineSchema.Type;

export interface ReadAloudVoicePreferences {
  engine: ReadAloudEngine;
  voice: string | null;
  speed: number;
}

export function readAloudVoiceOverride(
  overrides: Overrides,
  engine: ReadAloudEngine,
  defaultEngine: ReadAloudEngine,
) {
  const voice = overrides.voices?.[engine];
  return voice === undefined && engine === defaultEngine ? overrides.voice : voice;
}

export function resolveReadAloudPreferences(
  imported: ReadAloudVoicePreferences | null,
  overrides: Overrides,
) {
  const defaultEngine = imported?.engine ?? "kokoro";
  const engine = overrides.engine ?? defaultEngine;
  const voice = readAloudVoiceOverride(overrides, engine, defaultEngine);
  return {
    engine,
    voice:
      voice === undefined ? (engine === defaultEngine ? (imported?.voice ?? null) : null) : voice,
    speed: overrides.speed ?? imported?.speed ?? 1,
  };
}

export function saveReadAloudVoice(
  engine: ReadAloudEngine,
  defaultEngine: ReadAloudEngine,
  voice: string | null | undefined,
) {
  saveReadAloudOverrides(({ voice: legacyVoice, voices, ...settings }) => {
    const { [engine]: _previous, ...otherVoices } = voices ?? {};
    return {
      ...settings,
      ...(legacyVoice !== undefined && engine !== defaultEngine ? { voice: legacyVoice } : {}),
      voices: voice === undefined ? otherVoices : { ...otherVoices, [engine]: voice },
    };
  });
}

export function readReadAloudOverrides() {
  return readLocalStorageValue(storageKey, {}, overridesSchema);
}

export function saveReadAloudOverrides(update: (current: Overrides) => Overrides) {
  writeLocalStorageValue(storageKey, update, {}, overridesSchema);
}

export function useReadAloudOverrides() {
  return useLocalStorage(storageKey, {}, overridesSchema)[0];
}
