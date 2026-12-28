import { describe, expect, it } from "vitest";
import { maxTurnLength } from "./transcript-limits";
import {
  decodeTranscript,
  maxTranscriptLength,
  maxTranscriptLines,
  parseTranscript,
  transcriptValidationError,
} from "./transcript-parser";

describe("decodeTranscript", () => {
  it("decodes UTF-8 with or without a BOM and both UTF-16 byte orders", () => {
    for (const bytes of [
      [0x59, 0xc3, 0xa9],
      [0xef, 0xbb, 0xbf, 0x59, 0xc3, 0xa9],
      [0xff, 0xfe, 0x59, 0x00, 0xe9, 0x00],
      [0xfe, 0xff, 0x00, 0x59, 0x00, 0xe9],
    ]) {
      expect(decodeTranscript(Uint8Array.from(bytes).buffer)).toBe("Yé");
    }
    expect(decodeTranscript(new ArrayBuffer(0))).toBe("");
  });
});

describe("parseTranscript", () => {
  it("keeps plain paragraphs and splits labeled turns", () => {
    expect(
      parseTranscript(
        "\uFEFFHOST: Welcome.\r\nLet's get started.\r\nÉlodie: Sure.\r\n\r\nAn unlabeled line\r\nwrapped in the export.\0",
        "call.TXT",
      ),
    ).toEqual([
      { speaker: "you", text: "Welcome. Let's get started." },
      { speaker: "them", text: "Sure." },
      { speaker: "them", text: "An unlabeled line wrapped in the export." },
    ]);
  });

  it("accepts compact speaker labels without stripping URLs or timestamps", () => {
    expect(
      parseTranscript(
        "You:We will send the plan.\nSpeaker 2:Thanks!\n\nhttps://example.com\n\n10:30 discussion",
      ),
    ).toEqual([
      { speaker: "you", text: "We will send the plan." },
      { speaker: "them", text: "Thanks!" },
      { speaker: "them", text: "https://example.com" },
      { speaker: "them", text: "10:30 discussion" },
    ]);
  });

  it("strips light Markdown formatting before classifying speakers", () => {
    expect(
      parseTranscript(
        "- **FDE:** Let's *begin*.\n- **Customer:** Sounds good.",
        "call.md",
      ),
    ).toEqual([
      { speaker: "you", text: "Let's begin." },
      { speaker: "them", text: "Sounds good." },
    ]);
  });

  it("keeps URLs and times in unlabeled speech, even after words", () => {
    expect(
      parseTranscript("See https://example.com\n\nMeet at 10:30 UTC"),
    ).toEqual([
      { speaker: "them", text: "See https://example.com" },
      { speaker: "them", text: "Meet at 10:30 UTC" },
    ]);
    expect(parseTranscript("You:See https://example.com at 10:30 UTC")).toEqual(
      [{ speaker: "you", text: "See https://example.com at 10:30 UTC" }],
    );
  });

  it("keeps wrapped and oversized turns within the extraction budget", () => {
    const first = "a".repeat(maxTurnLength);
    const wrapped = parseTranscript(
      `You: ${first}\nAnd we will send the plan.`,
    );
    expect(wrapped).toEqual([
      { speaker: "you", text: first },
      { speaker: "you", text: "And we will send the plan." },
    ]);
    expect(parseTranscript(`Them: ${first}abc`)).toEqual([
      { speaker: "them", text: first },
      { speaker: "them", text: "abc" },
    ]);
  });

  it("strips underscore emphasis without changing identifiers", () => {
    expect(
      parseTranscript(
        "_You:_ Check retry_max_count and __retry_min_count__.",
        "call.md",
      ),
    ).toEqual([
      { speaker: "you", text: "Check retry_max_count and retry_min_count." },
    ]);
    expect(parseTranscript("retry_max_count", "call.md")).toEqual([
      { speaker: "them", text: "retry_max_count" },
    ]);
    expect(parseTranscript("_left retry_max_count _right_", "call.md")).toEqual(
      [{ speaker: "them", text: "_left retry_max_count right" }],
    );
  });

  it("extracts VTT voices and only retains spoken text", () => {
    const vtt = [
      "\uFEFFWEBVTT - exported\nKind: captions",
      "NOTE transcript export\nnot spoken",
      "STYLE\n::cue {color: lime}",
      "REGION\nid:caption",
      "speaker-intro\n00:00.100 --> 00:01.500 align:start\n<v Me><c.red>Hello</c> &amp; welcome\nto the call.</v>",
      "00:00:02.000 --> 00:00:04.000\n<v Ada>Thank you.</v> <v Host><00:00:03.000>Of course!</v>",
      "00:04.000 --> 00:05.000\nUnlabeled &lt;example&gt;",
    ].join("\n\n");
    const expected = [
      { speaker: "you", text: "Hello & welcome to the call." },
      { speaker: "them", text: "Thank you." },
      { speaker: "you", text: "Of course!" },
      { speaker: "them", text: "Unlabeled <example>" },
    ];
    expect(parseTranscript(vtt, "call.vtt")).toEqual(expected);
    expect(parseTranscript(vtt)).toEqual(expected);
  });

  it("joins multiline SRT cues without sequence numbers or timings", () => {
    const srt =
      "1\r\n00:00:00,000 --> 00:00:02,010\r\n<i>You: Good</i> morning.\r\nHow are you?\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nCustomer: Ready.";
    const expected = [
      { speaker: "you", text: "Good morning. How are you?" },
      { speaker: "them", text: "Ready." },
    ];
    expect(parseTranscript(srt, "call.srt")).toEqual(expected);
    expect(parseTranscript(srt)).toEqual(expected);
  });

  it("clears the VTT speaker at the closing voice tag", () => {
    expect(
      parseTranscript(
        [
          "WEBVTT",
          "00:00.100 --> 00:02.000\n<v Host>Hello.</v> No label. <v Ada>Hi.",
          "00:02.000 --> 00:03.000\n<v Ada>Okay.</v> You: Goodbye.",
        ].join("\n\n"),
        "voices.vtt",
      ),
    ).toEqual([
      { speaker: "you", text: "Hello." },
      { speaker: "them", text: "No label." },
      { speaker: "them", text: "Hi." },
      { speaker: "them", text: "Okay." },
      { speaker: "you", text: "Goodbye." },
    ]);
  });

  it("returns no lines for empty or malformed cues and rejects unknown file extensions", () => {
    expect(parseTranscript(" \r\n\0")).toEqual([]);
    expect(
      parseTranscript(
        "WEBVTT\n\nNOTE nothing\n\n00:00.100 --> 00:01.000\n<v Me></v>",
        "call.vtt",
      ),
    ).toEqual([]);
    expect(parseTranscript("1\nwrong timestamp\nHello", "call.srt")).toEqual(
      [],
    );
    expect(() => parseTranscript("Hello", "call.pdf")).toThrow("Choose a .txt");
  });

  it("enforces the API's transcript limits", () => {
    const line = { speaker: "you", text: "Hello" } as const;
    expect(transcriptValidationError([])).toContain("No spoken text");
    expect(transcriptValidationError([line])).toBe("");
    expect(
      transcriptValidationError(Array(maxTranscriptLines + 1).fill(line)),
    ).toContain("5,000 lines");
    expect(
      transcriptValidationError([
        { ...line, text: "a".repeat(maxTranscriptLength + 1) },
      ]),
    ).toContain("300,000 characters");
  });
});
