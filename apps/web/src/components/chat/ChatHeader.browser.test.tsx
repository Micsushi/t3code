import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

const persisted = vi.hoisted(() => ({ title: "" }));
const openMenu = vi.hoisted(() => vi.fn());
vi.mock(import("../../state/session"), async (importOriginal) => ({
  ...(await importOriginal()),
  useEnvironmentScope: () => true,
  readEnvironmentScope: () => true,
}));
vi.mock(import("../../state/use-orchestration-command"), async (importOriginal) => ({
  ...(await importOriginal()),
  useOrchestrationCommand: (() =>
    async ({ input }: { input: { title: string } }) => {
      persisted.title = input.title;
      return { _tag: "Success" };
    }) as never,
}));
vi.mock(import("~/hooks/useThreadActionMenu"), () => ({
  useThreadActionMenu: () => ({ openMenu, closeMenu: () => {} }),
}));

import { render, stubGlobal } from "../../../test/render";
import { ChatHeader } from "./ChatHeader";

function header(title: string, threadId = "thread", environmentId = "environment") {
  return (
    <>
      <ChatHeader
        activeThreadEnvironmentId={EnvironmentId.make(environmentId)}
        activeThreadId={ThreadId.make(threadId)}
        activeThreadTitle={title}
        isServerThread
        activeProject={null}
        parentThreadLink={null}
        onOpenThread={() => {}}
        rightPanelOpen={false}
        onNewThreadInProject={() => {}}
      />
      <div tabIndex={0}>Outside rename</div>
    </>
  );
}

it("opts in only the selected thread, even across remounts and environments", async () => {
  const legacyKey = "t3code:read-aloud-preferences";
  const legacyValue = localStorage.getItem(legacyKey);
  const threadId = "read-aloud-preference-test";
  const threadStorageKey = `t3code:thread-read-aloud:${JSON.stringify(`environment:${threadId}`)}`;
  localStorage.removeItem(threadStorageKey);
  localStorage.setItem(legacyKey, JSON.stringify({ autoRead: true }));
  using _restoreStorage = {
    [Symbol.dispose]: () => {
      if (legacyValue === null) localStorage.removeItem(legacyKey);
      else localStorage.setItem(legacyKey, legacyValue);
      localStorage.removeItem(threadStorageKey);
    },
  };
  {
    await using screen = await render(header("Director", threadId));
    const toggle = screen.getByRole("switch", { name: "Read replies aloud" });
    await expect.element(toggle).not.toBeChecked();
    toggle.element().focus();
    await userEvent.keyboard(" ");
    await expect.element(toggle).toBeChecked();
    await screen.rerender(header("Worker", "worker"));
    await expect.element(toggle).not.toBeChecked();
    await screen.rerender(header("Remote Director", threadId, "remote"));
    await expect.element(toggle).not.toBeChecked();
  }
  await using screen = await render(header("Director", threadId));
  const toggle = screen.getByRole("switch", { name: "Read replies aloud" });
  await expect.element(toggle).toBeChecked();
  toggle.element().focus();
  await userEvent.keyboard(" ");
  await expect.element(toggle).not.toBeChecked();
});

it.each(["blur", "Enter"] as const)(
  "preserves a concurrent title update when an untouched rename ends with %s",
  async (finish) => {
    persisted.title = "New thread";
    await using screen = await render(header(persisted.title));
    await screen.getByRole("button", { name: "Thread actions for New thread" }).dblClick();
    const input = screen.getByRole("textbox", { name: "Thread title" });
    await expect.element(input).toHaveValue("New thread");

    persisted.title = "Fix login redirect";
    await screen.rerender(header(persisted.title));
    if (finish === "Enter") await userEvent.keyboard("{Enter}");
    else await screen.getByText("Outside rename").click();

    await expect.element(input).not.toBeInTheDocument();
    expect(persisted.title).toBe("Fix login redirect");

    await screen.rerender(header(persisted.title));
    await screen.getByRole("button", { name: "Thread actions for Fix login redirect" }).dblClick();
    await screen.getByRole("textbox", { name: "Thread title" }).fill("My edited title");
    persisted.title = "Another concurrent title";
    await screen.rerender(header(persisted.title));
    await userEvent.keyboard("{Enter}");
    await expect
      .element(screen.getByRole("textbox", { name: "Thread title" }))
      .not.toBeInTheDocument();
    expect(persisted.title).toBe("My edited title");
  },
);

it("opens the thread menu on a desktop title click without waiting", async () => {
  openMenu.mockClear();
  using _bridge = stubGlobal("desktopBridge", {});
  await using screen = await render(header("New thread"));
  await screen.getByRole("button", { name: "Thread actions for New thread" }).click();
  expect(openMenu).toHaveBeenCalledOnce();
});

it("keeps the Escape that cancels a rename from also reaching window shortcuts", async () => {
  persisted.title = "New thread";
  await using screen = await render(header(persisted.title));
  await screen.getByRole("button", { name: "Thread actions for New thread" }).dblClick();
  const input = screen.getByRole("textbox", { name: "Thread title" });
  await input.fill("Unsaved title");

  // The thread find bar closes from a window keydown listener that skips handled events.
  const windowEscapes: boolean[] = [];
  const recordEscape = (event: KeyboardEvent) => {
    if (event.key === "Escape") windowEscapes.push(event.defaultPrevented);
  };
  window.addEventListener("keydown", recordEscape);
  using _listener = {
    [Symbol.dispose]: () => window.removeEventListener("keydown", recordEscape),
  };
  await userEvent.keyboard("{Escape}");

  await expect.element(input).not.toBeInTheDocument();
  expect(persisted.title).toBe("New thread");
  expect(windowEscapes).toEqual([true]);
});
