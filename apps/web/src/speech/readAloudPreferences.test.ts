import { describe, expect, it } from "vite-plus/test";

import {
  readReadAloudOverrides,
  resolveReadAloudPreferences,
  saveReadAloudOverrides,
} from "./readAloudPreferences";

describe("read-aloud preferences", () => {
  it("uses Flapstack defaults and applies T3 settings to the next playback", () => {
    const imported = { engine: "kokoro", voice: "af_bella", speed: 2 } as const;
    saveReadAloudOverrides(() => ({}));
    try {
      const first = resolveReadAloudPreferences(imported, readReadAloudOverrides());
      expect(first).toEqual({ engine: "kokoro", voice: "af_bella", speed: 2, autoRead: false });

      saveReadAloudOverrides((current) => ({ ...current, voice: "am_michael", speed: 3 }));
      expect(resolveReadAloudPreferences(imported, readReadAloudOverrides())).toEqual({
        engine: "kokoro",
        voice: "am_michael",
        speed: 3,
        autoRead: false,
      });
      expect(first).toMatchObject({ voice: "af_bella", speed: 2 });

      saveReadAloudOverrides(() => ({}));
      expect(resolveReadAloudPreferences(imported, readReadAloudOverrides())).toEqual(first);
    } finally {
      saveReadAloudOverrides(() => ({}));
    }
  });
});
