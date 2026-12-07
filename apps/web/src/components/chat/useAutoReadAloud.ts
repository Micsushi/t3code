import type { ScopedThreadRef } from "@t3tools/contracts";
import { useEffect, useRef } from "react";

import type { TimelineEntry } from "../../session-logic";
import { startReadAloud, useReadAloudBusy } from "../../speech/readAloudPlayback";
import { useReadAloudOverrides } from "../../speech/readAloudPreferences";
import type { TimelineLatestRun } from "./MessagesTimeline.logic";

export function useAutoReadAloud(
  threadKey: string | null,
  thread: ScopedThreadRef | null,
  latestRun: TimelineLatestRun | null,
  entries: ReadonlyArray<TimelineEntry>,
  ready: boolean,
) {
  const enabled = useReadAloudOverrides().autoRead === true;
  const busy = useReadAloudBusy(enabled);
  const previous = useRef<{ threadKey: string; completedAt: string | null } | null>(null);
  const completedAt = latestRun?.completedAt ?? null;
  const runId = latestRun?.runId;
  const completed = latestRun?.status === "completed";
  const response =
    enabled && completed
      ? entries.findLast(
          (entry): entry is Extract<TimelineEntry, { kind: "message" | "sent-message" }> =>
            (entry.kind === "message" &&
              entry.message.role === "assistant" &&
              entry.message.runId === runId &&
              !entry.message.streaming &&
              entry.message.text.trim() !== "") ||
            (entry.kind === "sent-message" && entry.runId === runId && entry.text.trim() !== ""),
        )
      : undefined;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- speaks newly completed responses without replaying the history loaded on entry
  useEffect(() => {
    if (!enabled || !ready || threadKey === null) {
      previous.current = null;
      return;
    }
    const last = previous.current;
    if (last?.threadKey !== threadKey) {
      previous.current = { threadKey, completedAt };
      return;
    }
    if (
      completedAt === null ||
      (last.completedAt !== null && completedAt <= last.completedAt) ||
      !response ||
      busy
    ) {
      return;
    }
    previous.current = { threadKey, completedAt };
    if (response.kind === "message") {
      startReadAloud(response.message.id, response.message.text, thread, true);
    } else {
      startReadAloud(response.id, response.text, thread, true);
    }
  }, [busy, completedAt, enabled, ready, response, thread, threadKey]);
}
