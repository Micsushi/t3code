import { describe, expect, it } from "vite-plus/test";

import {
  readReadAloudOverrides,
  resolveReadAloudPreferences,
  saveReadAloudOverrides,
  saveReadAloudVoice,
} from "./readAloudPreferences";

describe("read-aloud preferences", () => {
  it("uses Flapstack defaults and applies T3 settings to the next playback", () => {
    const imported = { engine: "kokoro", voice: "af_bella", speed: 2 } as const;
    saveReadAloudOverrides(() => ({}));
    try {
      const first = resolveReadAloudPreferences(imported, readReadAloudOverrides());
      expect(first).toEqual({ engine: "kokoro", voice: "af_bella", speed: 2 });

      saveReadAloudVoice("kokoro", imported.engine, "am_michael");
      saveReadAloudOverrides((current) => ({ ...current, speed: 3 }));
      expect(resolveReadAloudPreferences(imported, readReadAloudOverrides())).toEqual({
        engine: "kokoro",
        voice: "am_michael",
        speed: 3,
      });
      expect(first).toMatchObject({ voice: "af_bella", speed: 2 });

      saveReadAloudOverrides(() => ({}));
      expect(resolveReadAloudPreferences(imported, readReadAloudOverrides())).toEqual(first);
    } finally {
      saveReadAloudOverrides(() => ({}));
    }
  });

  it("restores each engine's voice and preserves earlier overrides", () => {
    const imported = { engine: "kokoro", voice: "af_bella", speed: 2 } as const;
    saveReadAloudOverrides(() => ({ voice: "am_michael" }));
    try {
      saveReadAloudOverrides((current) => ({ ...current, engine: "native-os" }));
      expect(resolveReadAloudPreferences(imported, readReadAloudOverrides())).toEqual({
        engine: "native-os",
        voice: null,
        speed: 2,
      });

      saveReadAloudVoice("native-os", imported.engine, "Windows Voice");
      saveReadAloudOverrides((current) => ({ ...current, engine: "kokoro" }));
      expect(resolveReadAloudPreferences(imported, readReadAloudOverrides()).voice).toBe(
        "am_michael",
      );

      saveReadAloudVoice("kokoro", imported.engine, undefined);
      expect(resolveReadAloudPreferences(imported, readReadAloudOverrides()).voice).toBe(
        "af_bella",
      );

      saveReadAloudOverrides((current) => ({ ...current, engine: "native-os" }));
      expect(resolveReadAloudPreferences(imported, readReadAloudOverrides()).voice).toBe(
        "Windows Voice",
      );
    } finally {
      saveReadAloudOverrides(() => ({}));
    }
  });
});
