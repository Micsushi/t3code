import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { LoaderCircleIcon, PauseIcon, PlayIcon, SquareIcon, Volume2Icon } from "lucide-react";
import { useRef } from "react";

import {
  startReadAloud,
  stopReadAloud,
  toggleReadAloudPause,
  useReadAloudPhase,
} from "../../speech/readAloudPlayback";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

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

  return (
    <span className="inline-flex items-center gap-1" data-reading={phase ? "" : undefined}>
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
      )}
    </span>
  );
}
