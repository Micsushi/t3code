import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  LoaderCircleIcon,
  PauseIcon,
  PlayIcon,
  SquareIcon,
  Volume2Icon,
} from "lucide-react";
import { useRef, useState } from "react";

import {
  seekReadAloud,
  setReadAloudSpeed,
  startReadAloud,
  stopReadAloud,
  toggleReadAloudPause,
  useReadAloudPhase,
  useReadAloudProgress,
} from "../../speech/readAloudPlayback";
import { READ_ALOUD_SPEEDS } from "../../speech/readAloudPreferences";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

function formatSpeechTime(seconds: number) {
  const elapsed = Math.floor(seconds);
  return `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;
}

function ReadAloudDetails({ id }: { id: string }) {
  const gt = useGT();
  const { position, duration, speed } = useReadAloudProgress(id);
  const progress = Math.min(position, duration);
  const time = formatSpeechTime(progress);
  const buffered = formatSpeechTime(duration);
  const speedLabel = (value: number) => gt("{speed}×", { speed: value });

  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-2 text-muted-foreground">
      {duration > 0 && (
        <>
          <input
            type="range"
            aria-label={gt("Seek buffered speech")}
            aria-valuetext={gt("{position} of {duration} buffered", {
              position: time,
              duration: buffered,
            })}
            min={0}
            max={duration}
            step="any"
            value={progress}
            onChange={(event) => seekReadAloud(id, event.currentTarget.valueAsNumber)}
            className="h-4 w-20 cursor-pointer rounded-full accent-primary focus-visible:outline-2 focus-visible:outline-ring"
          />
          <span className="whitespace-nowrap tabular-nums">
            {time} / {buffered}
          </span>
        </>
      )}
      {speed !== null && (
        <Select
          value={String(speed)}
          onValueChange={(value) => {
            if (value !== null) setReadAloudSpeed(id, Number(value));
          }}
        >
          <SelectTrigger size="xs" variant="ghost" aria-label={gt("Playback speed")}>
            <SelectValue>{speedLabel(speed)}</SelectValue>
          </SelectTrigger>
          <SelectPopup alignItemWithTrigger={false} matchTriggerWidth={false}>
            {(READ_ALOUD_SPEEDS.includes(speed)
              ? READ_ALOUD_SPEEDS
              : [...READ_ALOUD_SPEEDS, speed].sort((left, right) => left - right)
            ).map((rate) => (
              <SelectItem key={rate} value={String(rate)}>
                {speedLabel(rate)}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      )}
    </span>
  );
}

export function ReadAloudButton({
  id,
  text,
  thread,
}: {
  id: string;
  text: string;
  thread: ScopedThreadRef | null;
}) {
  const gt = useGT();
  const phase = useReadAloudPhase(id);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(true);
  const label =
    phase === "paused" ? gt("Resume reading") : phase ? gt("Pause reading") : gt("Read aloud");
  const Icon =
    phase === "paused"
      ? PlayIcon
      : phase === "preparing"
        ? LoaderCircleIcon
        : phase === "playing"
          ? PauseIcon
          : Volume2Icon;
  const detailsLabel = expanded ? gt("Hide speech controls") : gt("Show speech controls");

  return (
    <span
      className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-x-1"
      data-reading={phase ? "" : undefined}
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              ref={toggleRef}
              type="button"
              size="xs"
              variant={phase ? "ghost" : "ghost-muted"}
              aria-label={label}
              onClick={() => (phase ? toggleReadAloudPause(id) : startReadAloud(id, text, thread))}
            />
          }
        >
          <Icon className="size-3" />
        </TooltipTrigger>
        <TooltipPopup side="top">
          {phase === "preparing" ? gt("Preparing speech…") : label}
        </TooltipPopup>
      </Tooltip>
      {phase && (
        <>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  size="xs"
                  variant="ghost-muted"
                  aria-label={gt("Stop reading")}
                  onClick={() => {
                    toggleRef.current?.focus();
                    stopReadAloud(id);
                  }}
                />
              }
            >
              <SquareIcon className="size-3" />
            </TooltipTrigger>
            <TooltipPopup side="top">{gt("Stop reading")}</TooltipPopup>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  size="xs"
                  variant="ghost-muted"
                  aria-label={detailsLabel}
                  aria-expanded={expanded}
                  onClick={() => setExpanded((current) => !current)}
                />
              }
            >
              {expanded ? (
                <ChevronDownIcon className="size-3" />
              ) : (
                <ChevronRightIcon className="size-3" />
              )}
            </TooltipTrigger>
            <TooltipPopup side="top">{detailsLabel}</TooltipPopup>
          </Tooltip>
          {expanded && <ReadAloudDetails id={id} />}
        </>
      )}
    </span>
  );
}
