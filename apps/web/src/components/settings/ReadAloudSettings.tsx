import { useGT } from "gt-react";
import { useEffect, useState } from "react";

import { loadReadAloudDefaults } from "../../speech/readAloudDefaults";
import { localReadAloudVoices } from "../../speech/readAloudPlayback";
import {
  READ_ALOUD_VOICES,
  resolveReadAloudPreferences,
  saveReadAloudOverrides,
  type ReadAloudVoicePreferences,
  useReadAloudOverrides,
} from "../../speech/readAloudPreferences";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

const DEFAULT = "flapstack-default";
const SYSTEM = "system-default";
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3];

export function ReadAloudSettings() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const environmentId = usePrimaryEnvironmentId();
  const overrides = useReadAloudOverrides();
  const [flapstack, setFlapstack] = useState<ReadAloudVoicePreferences | null>(null);
  const [systemVoices, setSystemVoices] = useState<SpeechSynthesisVoice[]>([]);
  const preferences = resolveReadAloudPreferences(flapstack, overrides);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads the primary environment's Flapstack preferences
  useEffect(() => {
    const abort = new AbortController();
    void loadReadAloudDefaults(abort.signal, environmentId).then((result) => {
      if (!abort.signal.aborted) setFlapstack(result);
    });
    return () => abort.abort();
  }, [environmentId]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to the system's asynchronous voice catalog
  useEffect(() => {
    if (preferences.engine !== "native-os" || !window.speechSynthesis) return;
    const update = () => setSystemVoices(localReadAloudVoices());
    queueMicrotask(update);
    window.speechSynthesis.addEventListener("voiceschanged", update);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", update);
  }, [preferences.engine]);

  const native = preferences.engine === "native-os";
  const voices = native
    ? systemVoices.map((voice) => [voice.voiceURI, voice.name] as const)
    : READ_ALOUD_VOICES;
  const voiceLabel = (voice: string | null | undefined) =>
    voices.find(([id]) => id === voice)?.[1] ?? voice ?? (native ? gt("System default") : "Heart");
  const defaultVoice = voiceLabel(flapstack?.voice);
  const speedLabel = (speed: number) => gt("{speed}×", { speed });
  const defaultSpeed = speedLabel(flapstack?.speed ?? 1);
  const voiceValue = overrides.voice === undefined ? DEFAULT : (overrides.voice ?? SYSTEM);
  const speedValue = overrides.speed === undefined ? DEFAULT : String(overrides.speed);
  const speeds = [...new Set([...SPEEDS, preferences.speed])].sort((a, b) => a - b);

  return (
    <SettingsSection id="voice-read-aloud" title={gt("Read aloud")}>
      <SettingsRow
        {...setting("read-aloud-voice")}
        control={
          <Select
            value={voiceValue}
            onValueChange={(voice) => {
              if (voice === null) return;
              saveReadAloudOverrides(({ voice: _voice, ...rest }) =>
                voice === DEFAULT ? rest : { ...rest, voice: voice === SYSTEM ? null : voice },
              );
            }}
          >
            <SelectTrigger size="sm" aria-label={gt("Playback voice")}>
              <SelectValue>
                {overrides.voice === undefined
                  ? gt("Default ({value})", { value: defaultVoice })
                  : voiceLabel(overrides.voice)}
              </SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              <SelectItem value={DEFAULT}>
                {gt("Default ({value})", { value: defaultVoice })}
              </SelectItem>
              {native && <SelectItem value={SYSTEM}>{gt("System default")}</SelectItem>}
              {voices.map(([id, label]) => (
                <SelectItem key={id} value={id}>
                  {label}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
      <SettingsRow
        {...setting("read-aloud-speed")}
        control={
          <Select
            value={speedValue}
            onValueChange={(speed) => {
              if (speed === null) return;
              saveReadAloudOverrides(({ speed: _speed, ...rest }) =>
                speed === DEFAULT ? rest : { ...rest, speed: Number(speed) },
              );
            }}
          >
            <SelectTrigger size="sm" aria-label={gt("Playback speed")}>
              <SelectValue>
                {overrides.speed === undefined
                  ? gt("Default ({value})", { value: defaultSpeed })
                  : speedLabel(preferences.speed)}
              </SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              <SelectItem value={DEFAULT}>
                {gt("Default ({value})", { value: defaultSpeed })}
              </SelectItem>
              {speeds.map((speed) => (
                <SelectItem key={speed} value={String(speed)}>
                  {speedLabel(speed)}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
      <SettingsRow
        {...setting("read-aloud-auto")}
        description={gt("Read new responses in the open thread.")}
        control={
          <Switch
            size="sm"
            aria-label={gt("Auto-read new responses")}
            checked={preferences.autoRead}
            onCheckedChange={(autoRead) =>
              saveReadAloudOverrides((current) => ({ ...current, autoRead }))
            }
          />
        }
      />
    </SettingsSection>
  );
}
