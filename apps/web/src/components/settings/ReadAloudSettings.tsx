import { useGT } from "gt-react";
import { LoaderCircleIcon, PlayIcon, SquareIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { loadReadAloudDefaults } from "../../speech/readAloudDefaults";
import {
  localReadAloudVoices,
  startReadAloud,
  stopReadAloud,
  useReadAloudPhase,
} from "../../speech/readAloudPlayback";
import {
  READ_ALOUD_SPEEDS,
  READ_ALOUD_VOICES,
  type ReadAloudEngine,
  readAloudVoiceOverride,
  resolveReadAloudPreferences,
  saveReadAloudOverrides,
  saveReadAloudVoice,
  type ReadAloudVoicePreferences,
  useReadAloudOverrides,
} from "../../speech/readAloudPreferences";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

const DEFAULT = "flapstack-default";
const SYSTEM = "system-default";
const PREVIEW_ID = "settings:read-aloud-preview";

export function ReadAloudSettings() {
  const gt = useGT();
  const setting = useSearchableSetting();
  const environmentId = usePrimaryEnvironmentId();
  const overrides = useReadAloudOverrides();
  const [flapstack, setFlapstack] = useState<ReadAloudVoicePreferences | null>(null);
  const [systemVoices, setSystemVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [previewText, setPreviewText] = useState<string>();
  const previewPhase = useReadAloudPhase(PREVIEW_ID);
  const sample = previewText ?? gt("This is how replies will sound.");
  const preferences = resolveReadAloudPreferences(flapstack, overrides);
  const defaultEngine = flapstack?.engine ?? "kokoro";
  const voiceOverride = readAloudVoiceOverride(overrides, preferences.engine, defaultEngine);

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

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- stops the audio preview when leaving settings
  useEffect(() => () => stopReadAloud(PREVIEW_ID), []);

  const native = preferences.engine === "native-os";
  const voices = native
    ? systemVoices.map((voice) => [voice.voiceURI, voice.name] as const)
    : READ_ALOUD_VOICES;
  const voiceLabel = (voice: string | null | undefined) =>
    voices.find(([id]) => id === voice)?.[1] ?? voice ?? (native ? gt("System default") : "Heart");
  const defaultVoice = voiceLabel(preferences.engine === defaultEngine ? flapstack?.voice : null);
  const engineLabel = (engine: ReadAloudEngine) =>
    engine === "kokoro" ? gt("Kokoro") : gt("System voice");
  const speedLabel = (speed: number) => gt("{speed}×", { speed });
  const defaultSpeed = speedLabel(flapstack?.speed ?? 1);
  const voiceValue = voiceOverride === undefined ? DEFAULT : (voiceOverride ?? SYSTEM);
  const speedValue = overrides.speed === undefined ? DEFAULT : String(overrides.speed);
  const speeds = [...new Set([...READ_ALOUD_SPEEDS, preferences.speed])].sort((a, b) => a - b);

  return (
    <SettingsSection id="voice-read-aloud" title={gt("Read aloud")}>
      <SettingsRow
        {...setting("read-aloud-engine")}
        control={
          <Select<ReadAloudEngine | typeof DEFAULT>
            value={overrides.engine ?? DEFAULT}
            onValueChange={(engine) => {
              if (engine === null) return;
              stopReadAloud(PREVIEW_ID);
              saveReadAloudOverrides(({ engine: _engine, ...rest }) =>
                engine === DEFAULT ? rest : { ...rest, engine },
              );
            }}
          >
            <SelectTrigger size="sm" aria-label={gt("Playback engine")}>
              <SelectValue>
                {overrides.engine === undefined
                  ? gt("Default ({value})", { value: engineLabel(defaultEngine) })
                  : engineLabel(overrides.engine)}
              </SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              <SelectItem value={DEFAULT}>
                {gt("Default ({value})", { value: engineLabel(defaultEngine) })}
              </SelectItem>
              <SelectItem value="kokoro">{engineLabel("kokoro")}</SelectItem>
              <SelectItem value="native-os">{engineLabel("native-os")}</SelectItem>
            </SelectPopup>
          </Select>
        }
      />
      <SettingsRow
        {...setting("read-aloud-voice")}
        control={
          <Select
            value={voiceValue}
            onValueChange={(voice) => {
              if (voice === null) return;
              stopReadAloud(PREVIEW_ID);
              saveReadAloudVoice(
                preferences.engine,
                defaultEngine,
                voice === DEFAULT ? undefined : voice === SYSTEM ? null : voice,
              );
            }}
          >
            <SelectTrigger size="sm" aria-label={gt("Playback voice")}>
              <SelectValue>
                {voiceOverride === undefined
                  ? gt("Default ({value})", { value: defaultVoice })
                  : voiceLabel(voiceOverride)}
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
              stopReadAloud(PREVIEW_ID);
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
        {...setting("read-aloud-preview")}
        control={
          <div className="flex w-80 max-w-full min-w-0 items-center gap-2">
            <Input
              size="sm"
              aria-label={gt("Voice preview text")}
              value={sample}
              onChange={(event) => setPreviewText(event.target.value)}
            />
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="outline"
                    aria-label={gt("Preview voice")}
                    aria-busy={previewPhase === "preparing"}
                    disabled={previewPhase !== null || sample.trim() === ""}
                    onClick={() => startReadAloud(PREVIEW_ID, sample, null)}
                  />
                }
              >
                {previewPhase === "preparing" ? <LoaderCircleIcon /> : <PlayIcon />}
              </TooltipTrigger>
              <TooltipPopup>{gt("Preview voice")}</TooltipPopup>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    size="icon-sm"
                    variant="outline"
                    aria-label={gt("Stop voice preview")}
                    disabled={previewPhase === null}
                    onClick={() => stopReadAloud(PREVIEW_ID)}
                  />
                }
              >
                <SquareIcon />
              </TooltipTrigger>
              <TooltipPopup>{gt("Stop voice preview")}</TooltipPopup>
            </Tooltip>
          </div>
        }
      />
    </SettingsSection>
  );
}
