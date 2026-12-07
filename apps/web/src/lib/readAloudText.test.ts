import { describe, expect, it } from "vite-plus/test";

import { getReadAloudText } from "./readAloudText";

describe("getReadAloudText", () => {
  it("keeps whole paragraphs, all sections, and longer prose lists", () => {
    const longParagraph = "This is another sentence in the full reply. ".repeat(40).trim();
    const items = [
      "First detail.",
      "Second detail.",
      "Third detail.",
      "Fourth detail.",
      "Fifth detail.",
      "Sixth detail.",
    ];
    const markdown = [
      "## Spoken",
      "Here's the **first** paragraph.",
      "",
      "> A quoted paragraph.",
      "",
      "## Details",
      longParagraph,
      "",
      ...items.map((item) => `- ${item}`),
      "",
      "Done.",
    ].join("\r\n");

    expect(getReadAloudText(markdown)).toBe(
      [
        "Spoken",
        "Here's the first paragraph.",
        "A quoted paragraph.",
        "Details",
        longParagraph,
        ...items,
        "Done.",
      ].join("\n\n"),
    );
  });

  it("omits code blocks, tables, and raw URLs while keeping link labels and inline code", () => {
    const markdown = [
      "Read [**the guide**](https://example.com/docs_(new)) or [the notes][notes] after running `setup`.",
      "",
      "````md",
      "```ts",
      "const fenced = true;",
      "```",
      "````",
      "",
      "~~~text",
      "Never speak this.",
      "~~~",
      "",
      "    indented code",
      "",
      "Item | Result",
      "--- | ---",
      "| Internal key | Pass |",
      "",
      "https://example.com",
      "",
      "For <https://example.org/docs_(new)> more details, see the guide.",
      "",
      "www.example.net",
      "",
      "[notes]: https://example.com/notes",
      "",
      "Continue here.",
    ].join("\n");

    expect(getReadAloudText(markdown)).toBe(
      "Read the guide or the notes after running setup.\n\nFor more details, see the guide.\n\nContinue here.",
    );
  });

  it("omits raw tool output without discarding ordinary prose around it", () => {
    const markdown = [
      "Error handling stays in the response.",
      "",
      "INFO Running the tool",
      "2026-12-07T12:00:00Z WARN Still running",
      "[DEBUG] Process started",
      "    at runner (tool.js:12:3)",
      "",
      "{",
      '  "result": ["literal }", {"path": "internal"}]',
      "}",
      "",
      "diff --git a/app.ts b/app.ts",
      "index 1a2b3c..4d5e6f 100644",
      "--- a/app.ts",
      "+++ b/app.ts",
      "@@ -1,2 +1,2 @@",
      " context line",
      "-old implementation",
      "+new implementation",
      "\\ No newline at end of file",
      "",
      "The result is ready.",
    ].join("\n");

    expect(getReadAloudText(markdown)).toBe(
      "Error handling stays in the response.\n\nThe result is ready.",
    );
  });

  it("produces no speech for a URL followed by an unfinished code fence", () => {
    expect(getReadAloudText("https://example.com.\n\n```ts\nconst incomplete = true;")).toBe("");
  });
});
