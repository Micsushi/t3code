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

const overridesSchema = Schema.Struct({
  voice: Schema.optionalKey(Schema.NullOr(Schema.String)),
  speed: Schema.optionalKey(Schema.Number.check(Schema.isBetween({ minimum: 0.5, maximum: 3 }))),
  autoRead: Schema.optionalKey(Schema.Boolean),
});
const storageKey = "t3code:read-aloud-preferences";
type Overrides = typeof overridesSchema.Type;

export interface ReadAloudVoicePreferences {
  engine: "kokoro" | "native-os";
  voice: string | null;
  speed: number;
}

export function resolveReadAloudPreferences(
  imported: ReadAloudVoicePreferences | null,
  overrides: Overrides,
) {
  return {
    engine: imported?.engine ?? "kokoro",
    voice: overrides.voice === undefined ? (imported?.voice ?? null) : overrides.voice,
    speed: overrides.speed ?? imported?.speed ?? 1,
    autoRead: overrides.autoRead ?? false,
  };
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
