import type { Line } from "./extract";
import { maxTurnLength } from "./transcript-limits";

const formats = ["txt", "md", "vtt", "srt"] as const;

export const transcriptFileTypes = formats
  .map((format) => `.${format}`)
  .join(",");
export const maxTranscriptLines = 5000;
export const maxTranscriptLength = 300_000;

export function decodeTranscript(buffer: ArrayBuffer) {
  const [first, second] = new Uint8Array(
    buffer,
    0,
    Math.min(buffer.byteLength, 2),
  );
  const encoding =
    first === 0xff && second === 0xfe
      ? "utf-16le"
      : first === 0xfe && second === 0xff
        ? "utf-16be"
        : "utf-8";
  return new TextDecoder(encoding).decode(buffer);
}

const vttTiming =
  /^(?:\d{2,}:)?\d{2}:\d{2}\.\d{3}[ \t]+-->[ \t]+(?:\d{2,}:)?\d{2}:\d{2}\.\d{3}(?:[ \t].*)?$/;
const srtTiming =
  /^\d{2,}:\d{2}:\d{2},\d{3}[ \t]+-->[ \t]+\d{2,}:\d{2}:\d{2},\d{3}(?:[ \t].*)?$/;
const vttHeader = /^WEBVTT(?:[ \t].*)?$/;
const speakerLabel = /^([\p{L}\p{N}][\p{L}\p{N} ._'’()-]{0,59}):\s*(.+)$/u;
const nonSpeakerPrefix = /^(?:[a-z][a-z\d+.-]*:\/\/|\d+:\d{2}\b)/i;
const ownLabels = new Set(["you", "me", "fde", "host"]);
const vttEntities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  nbsp: " ",
  lrm: "\u200e",
  rlm: "\u200f",
};

function speaker(label: string): Line["speaker"] {
  return ownLabels.has(label.trim().toLowerCase()) ? "you" : "them";
}

function addTurn(lines: Line[], speaker: Line["speaker"], text: string) {
  while (text.length > maxTurnLength) {
    const prefix = text.slice(0, maxTurnLength);
    const space = prefix.lastIndexOf(" ");
    const end =
      space > 0
        ? space
        : /[\uD800-\uDBFF]$/.test(prefix)
          ? maxTurnLength - 1
          : maxTurnLength;
    lines.push({ speaker, text: text.slice(0, end).trimEnd() });
    text = text.slice(end).trimStart();
  }
  if (text) lines.push({ speaker, text });
}

function append(lines: Line[], line: string, continuation: boolean) {
  const text = line.trim();
  if (!text) return;
  const labeled = nonSpeakerPrefix.test(text) ? null : speakerLabel.exec(text);
  if (labeled) {
    addTurn(lines, speaker(labeled[1]), labeled[2].trim());
    return;
  }
  const previous = continuation ? lines.at(-1) : undefined;
  if (previous && previous.text.length + 1 + text.length <= maxTurnLength)
    previous.text += ` ${text}`;
  else addTurn(lines, previous?.speaker ?? "them", text);
}

function stripMarkdown(line: string) {
  return line
    .replace(/^\s*(?:#{1,6}\s+|>\s*|[-+*]\s+|\d+\.\s+)/, "")
    .replace(/(\*\*|\*|\x60)(\S(?:.*?\S)?)\1/g, "$2")
    .replace(
      /(?<![\p{L}\p{N}_])(__?)([^\s_](?:.*?[^\s_])?)\1(?![\p{L}\p{N}_])/gu,
      "$2",
    );
}

function cueLines(payload: string[], format: "vtt" | "srt") {
  const lines: Line[] = [];
  if (format === "vtt") {
    const parts = payload
      .join(" ")
      .split(/<v(?:\.[^\s>]*)?[ \t]+([^>]+)>|<\/v>/gi);
    for (let index = 0; index < parts.length; index += 2) {
      const text = parts[index]
        .replace(/<[^>]*>/g, "")
        .replace(
          /&(amp|lt|gt|nbsp|lrm|rlm);/g,
          (_, key: string) => vttEntities[key],
        )
        .trim();
      if (!text) continue;
      const label = parts[index - 1];
      if (label) addTurn(lines, speaker(label), text);
      else append(lines, text, false);
    }
  } else {
    for (const line of payload)
      append(
        lines,
        line.replace(/<\/?(?:b|i|u|font)(?:\s[^>]*)?>/gi, ""),
        true,
      );
  }
  return lines;
}

export function parseTranscript(input: string, filename?: string): Line[] {
  const raw = input.replaceAll("\0", "").replace(/\r\n?/g, "\n").trim();
  const rows = raw.split("\n");
  const extension = filename?.split(".").at(-1)?.toLowerCase();
  const format = filename
    ? formats.find((item) => item === extension && filename.includes("."))
    : vttHeader.test(rows[0]) ||
        rows.some((line) => vttTiming.test(line.trim()))
      ? "vtt"
      : rows.some((line) => srtTiming.test(line.trim()))
        ? "srt"
        : "txt";
  if (!format) throw new Error("Choose a .txt, .md, .vtt, or .srt file.");

  const lines: Line[] = [];
  const paragraphs = raw.split(/\n(?:[ \t]*\n)+/);
  if (format === "vtt" || format === "srt") {
    const timing = format === "vtt" ? vttTiming : srtTiming;
    for (const paragraph of paragraphs) {
      const block = paragraph.split("\n");
      if (
        format === "vtt" &&
        (vttHeader.test(block[0]) ||
          /^(?:NOTE|STYLE|REGION)(?:[ \t]|$)/.test(block[0]))
      )
        continue;
      const start = timing.test(block[0].trim()) ? 0 : 1;
      if (timing.test(block[start]?.trim() ?? ""))
        lines.push(...cueLines(block.slice(start + 1), format));
    }
  } else {
    for (const paragraph of paragraphs) {
      let continuation = false;
      for (const row of paragraph.split("\n")) {
        const line = format === "md" ? stripMarkdown(row) : row;
        if (!line.trim()) continue;
        append(lines, line, continuation);
        continuation = true;
      }
    }
  }
  return lines;
}

export function transcriptValidationError(lines: Line[]) {
  if (!lines.length) return "No spoken text was found in the transcript.";
  if (
    lines.length > maxTranscriptLines ||
    lines.reduce((length, line) => length + line.text.length, 0) >
      maxTranscriptLength
  )
    return "Use a transcript with up to 5,000 lines and 300,000 characters of spoken text.";
  return "";
}
