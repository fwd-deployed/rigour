import { describe, expect, it } from "vitest";
import {
  generateAccountStatusMarkdown,
  generateDeploymentStatusMarkdown,
  statusExportFilename,
} from "./status-export";

const generatedAt = new Date("2026-12-26T12:00:00Z");
const account = {
  name: "Élan [North]",
  tier: "Enterprise",
  health: "Yellow",
  industry: "Healthcare <research>",
  lastActivityAt: new Date("2026-12-25"),
  fdeOwner: { name: "Maya Chen" },
  slackChannelUrl: "https://example.com/slack",
  docsUrl: "javascript:alert(1)",
} as const;
const deployment = {
  title: "Clinical intake triage",
  stage: "Building",
  targetGoLiveDate: "2027-01-15",
  fdeOwner: { name: "Alex Rivera" },
  successCriteria: "Confirm [acceptance criteria](https://example.com/plan).",
  complianceNotes: "<img src=tracker> [bad](javascript:alert(1))",
  repoUrl: "https://github.com/example/rigour",
  trackerUrl: "https://linear.app/example/project/intake",
} as const;
const ask = {
  title: "Audit history",
  kind: "Product Feedback",
  priority: "P1",
  status: "Open",
  waitingOn: "Core Product",
  externalUrl: "https://linear.app/example/issue/1",
} as const;
const followUp = {
  kind: "Follow-up",
  summary: "See [meeting notes](https://example.com/notes)",
  occurredAt: new Date("2026-12-20"),
  dueAt: new Date("2026-12-25"),
  completedAt: null,
} as const;
const empty = { asks: [], followUps: [], recentActivity: [] };

describe("Markdown status export", () => {
  it("summarizes active deployments, actionable asks, and open follow-ups for an account", () => {
    const result = generateAccountStatusMarkdown(
      {
        account,
        deployments: [
          deployment,
          { ...deployment, title: "Parked deployment", stage: "Paused" },
          { ...deployment, title: "Handed off", stage: "Handover" },
        ],
        asks: [
          { ...ask, priority: "P2", title: "Normal ask" },
          ask,
          {
            ...ask,
            title: "Delivery blocker",
            kind: "Blocker",
            priority: "P2",
          },
          { ...ask, title: "Completed ask", status: "Done" },
          { ...ask, title: "Declined ask", status: "Won't Do" },
        ],
        followUps: [
          { ...followUp, summary: "No deadline", dueAt: null },
          { ...followUp, summary: "Next week", dueAt: new Date("2026-12-30") },
          followUp,
          {
            ...followUp,
            summary: "Completed follow-up",
            completedAt: generatedAt,
          },
        ],
        recentActivity: [],
      },
      generatedAt,
    );
    expect(result).toContain("# Élan \\[North\\] — Account Status");
    expect(result).toContain("**Tier:** Enterprise · **Health:** Yellow");
    expect(result).toContain("**Industry:** Healthcare &lt;research&gt;");
    expect(result).toContain("**Last activity:** 2026-12-25");
    expect(result).toContain("[Slack](<https://example.com/slack>)");
    expect(result).toContain(
      "## Active Deployments\n\n- **Clinical intake triage** — Building · Go-live: 2027-01-15 · FDE: Alex Rivera",
    );
    expect(result).toContain(
      "**P1** · Audit history — Product Feedback · Open · Waiting on Core Product · [Open issue](<https://linear.app/example/issue/1>)",
    );
    expect(result.indexOf("Delivery blocker")).toBeLessThan(
      result.indexOf("Audit history"),
    );
    expect(result.indexOf("Audit history")).toBeLessThan(
      result.indexOf("Normal ask"),
    );
    expect(result).toContain(
      "Due 2026-12-25 · **Overdue** — See [meeting notes](<https://example.com/notes>)",
    );
    expect(result).toContain("Due 2026-12-30 — Next week");
    expect(result).toContain("No due date — No deadline");
    expect(result).not.toMatch(
      /Parked deployment|Handed off|Completed ask|Declined ask|Completed follow-up|javascript:/,
    );
  });

  it("includes deployment notes and only the five most recent activities", () => {
    const result = generateDeploymentStatusMarkdown(
      {
        ...empty,
        account,
        deployment,
        recentActivity: [1, 3, 4, 6, 2, 5].map((index) => ({
          ...followUp,
          kind: "Note",
          summary: `Log ${index}`,
          occurredAt: new Date(`2026-12-2${index}`),
        })),
      },
      generatedAt,
    );
    expect(result).toContain("# Clinical intake triage — Deployment Status");
    expect(result).toContain("**Account:** Élan \\[North\\] (Enterprise)");
    expect(result).toContain("**Target go-live:** 2027-01-15");
    expect(result).toContain("https://linear.app/example/project/intake");
    expect(result).toContain("https://github.com/example/rigour");
    expect(result).toContain("## Success Criteria & Compliance Notes");
    expect(result).toContain(
      "Confirm [acceptance criteria](<https://example.com/plan>).",
    );
    expect(result).toContain(
      "&lt;img src=tracker&gt; \\[bad\\](javascript:alert(1))",
    );
    expect(result).not.toMatch(/<img|\[bad\]\(|Account docs/);
    expect(result.split("## Recent Activity\n\n")[1]).toBe(
      "- 2026-12-26 · Note — Log 6\n- 2026-12-25 · Note — Log 5\n- 2026-12-24 · Note — Log 4\n- 2026-12-23 · Note — Log 3\n- 2026-12-22 · Note — Log 2\n",
    );
  });

  it("provides explicit empty states and omits missing optional fields", () => {
    const accountReport = generateAccountStatusMarkdown(
      {
        ...empty,
        account: {
          ...account,
          industry: null,
          slackChannelUrl: null,
          lastActivityAt: null,
        },
        deployments: [],
      },
      generatedAt,
    );
    const deploymentReport = generateDeploymentStatusMarkdown(
      {
        ...empty,
        account: { ...account, slackChannelUrl: null },
        deployment: {
          ...deployment,
          targetGoLiveDate: null,
          successCriteria: "   ",
          complianceNotes: null,
          trackerUrl: "//example.com",
          repoUrl: "https://name@example.com",
        },
      },
      generatedAt,
    );
    for (const report of [accountReport, deploymentReport]) {
      expect(report).toContain("No open asks.");
      expect(report).toContain("No open follow-ups.");
      expect(report).toContain("No activity recorded.");
      expect(report).not.toContain("**Links:**");
    }
    expect(accountReport).toContain("No active deployments.");
    expect(accountReport).not.toContain("**Industry:**");
    expect(deploymentReport).not.toContain("## Success Criteria");
    expect(deploymentReport).toContain("**Target go-live:** Not set");
  });

  it("preserves multiline deployment notes and fenced code without activating unsafe content", () => {
    const result = generateDeploymentStatusMarkdown(
      {
        ...empty,
        account,
        deployment: {
          ...deployment,
          successCriteria: [
            "Check the [runbook][docs] before testing.",
            "",
            "```yaml",
            "checks:",
            "  - name: audit",
            "    expected: true",
            "```",
            "",
            "[docs]: https://example.com/runbook",
          ].join("\n"),
          complianceNotes: [
            "- Keep identifiers out of logs.",
            "  - Include only the fields below.",
            "",
            "```text",
            "record:",
            "    id: masked",
            "```",
            "",
            "![remote pixel](https://example.com/pixel) [unsafe](javascript:alert(1))",
          ].join("\n"),
        },
      },
      generatedAt,
    );
    expect(result).toContain(
      "### Success criteria\n\nCheck the [runbook](<https://example.com/runbook>) before testing.",
    );
    expect(result).toContain(
      "\n\n```yaml\nchecks:\n  - name: audit\n    expected: true\n```\n",
    );
    expect(result).toContain(
      "### Compliance notes\n\n* Keep identifiers out of logs.\n  * Include only the fields below.",
    );
    expect(result).toContain("\n\n```text\nrecord:\n    id: masked\n```\n");
    expect(result).not.toMatch(/!\[|example\.com\/pixel|\[unsafe\]\(/);
    expect(result).toContain("## Open Blockers & Asks");
  });

  it("uses a filesystem-safe slug and a UTC date in the filename", () => {
    expect(
      statusExportFilename(
        "  Élan / NORTH — Launch  ",
        new Date("2026-12-25T22:30:00-05:00"),
      ),
    ).toBe("rigour-elan-north-launch-status-2026-12-26.md");
    expect(statusExportFilename("../🚀", generatedAt)).toBe(
      "rigour-record-status-2026-12-26.md",
    );
  });
});
