import type { Root, RootContent } from "hast";

import { markdownTree } from "../markdown/wordsHast";

const DIFF_START = /^(?:diff --git |@@+ -\d|index [\da-f]+\.\.[\da-f]+\b)/;
const DIFF_LINE =
  /^(?:[ +-]|\\ No newline at end of file|(?:new file|deleted file|old|new) mode |(?:similarity|dissimilarity) index |(?:rename|copy) (?:from|to) |Binary files )/;
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const LOG_LINE =
  /^\s*(?:(?:\[[^\]]+\]|\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\S+)\s*)*(?:\[(?:TRACE|DEBUG|INFO|WARN(?:ING)?|ERROR|FATAL)\]|(?:TRACE|DEBUG|INFO|WARN(?:ING)?|ERROR|FATAL)\b)/;
const LOG_LEVEL_WITH_COLON = /^\s*(?:trace|debug|info|warn(?:ing)?|error|fatal):\s/i;
const STACK_TRACE = /^\s*at\s+(?:\S.*\()?[^()]+:\d+:\d+\)?\s*$/;
const JSON_START = /^\s*(?:\{\s*(?:"|\}?$)|\[\s*$)/;
const JSON_LINE = /^\s*(?:"(?:[^"\\]|\\.)+"\s*:|[}\]],?\s*$)/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const RAW_URL = /\b(?:[a-z][\da-z+.-]*:\/\/|www\.|mailto:)(?:\([^()\s]*\)|[^\s<>"“”()])+/gi;
const OMITTED_ELEMENTS = new Set(["pre", "table", "hr", "script", "style", "template"]);
const PARAGRAPH_ELEMENT = /^(?:p|li|blockquote|div|h[1-6])$/;

function jsonEnd(lines: string[], start: number): number {
  let depth = 0;
  for (let index = start; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (!line.trim()) break;
    for (const [token] of line.matchAll(/"(?:[^"\\]|\\.)*"|[[\]{}]/g)) {
      if (token === "{" || token === "[") depth += 1;
      else if (token === "}" || token === "]") depth -= 1;
    }
    if (depth > 0) continue;
    try {
      JSON.parse(lines.slice(start, index + 1).join("\n"));
      return index;
    } catch {
      break;
    }
  }
  return start - 1;
}

function withoutToolOutput(markdown: string): string {
  const lines = markdown.split(/\r\n?|\n/);
  const kept: string[] = [];
  let fence: string | undefined;
  let inDiff = false;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (!fence) {
      if (
        DIFF_START.test(line) ||
        (line.startsWith("--- ") && lines[index + 1]?.startsWith("+++ "))
      ) {
        inDiff = true;
        continue;
      }
      if (inDiff && DIFF_LINE.test(line)) continue;
      inDiff = false;
    }

    const fenceMatch = FENCE.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1]!;
      const info = fenceMatch[2]!;
      if (fence && marker.startsWith(fence) && !info.trim()) fence = undefined;
      else if (!fence && (!marker.startsWith("`") || !info.includes("`"))) fence = marker;
    } else if (!fence) {
      if (JSON_START.test(line)) {
        const end = jsonEnd(lines, index);
        if (end >= index) {
          index = end;
          continue;
        }
      }
      if (
        LOG_LINE.test(line) ||
        LOG_LEVEL_WITH_COLON.test(line) ||
        STACK_TRACE.test(line) ||
        JSON_LINE.test(line)
      ) {
        continue;
      }
    }
    kept.push(line);
  }
  return kept.join("\n");
}

function readNode(node: Root | RootContent): string {
  if (node.type === "text") return node.value.replace(/\s+/g, " ");
  if (node.type === "root") return node.children.map(readNode).join("");
  if (node.type !== "element" || OMITTED_ELEMENTS.has(node.tagName)) return "";
  if (node.tagName === "br") return " ";
  if (node.tagName === "img") return String(node.properties.alt ?? "");

  const text = node.children.map(readNode).join("");
  return PARAGRAPH_ELEMENT.test(node.tagName) ? `\n\n${text}\n\n` : text;
}

export function getReadAloudText(markdown: string): string {
  const text = readNode(markdownTree(withoutToolOutput(markdown)));
  return text
    .split(/\n{2,}/)
    .map((paragraph) => {
      if (TABLE_ROW.test(paragraph)) return "";
      const cleaned = paragraph.replace(RAW_URL, (url) => url.match(/[.,!?;:]+$/)?.[0] ?? "");
      if (cleaned === paragraph) return paragraph.trim();
      if (!/[\p{L}\p{N}]/u.test(cleaned)) return "";
      return cleaned
        .replace(/\( *\)/g, "")
        .replace(/ {2,}/g, " ")
        .replace(/ (?=[.,!?;:)])/g, "")
        .trim();
    })
    .filter(Boolean)
    .join("\n\n");
}
