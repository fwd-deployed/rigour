import { words } from "../agent/records";
import type { DeploymentConnector } from "../deployment-topology";
import type { Card } from "./types";

export type Graph = {
  account: { id: string; name: string; environmentNotes: string | null };
  /** The call's use case, or all of the account's when none matched. */
  useCases: {
    id: string;
    title: string;
    successCriteria: string | null;
    promisedIntegrations: string | null;
    complianceNotes: string | null;
    targetGoLiveDate: string | null;
  }[];
  useCaseId: string | null;
  deployments: {
    id: string;
    name: string;
    deploymentType: string;
    environment: string;
    cloudProvider: string;
    region: string | null;
    networkingStack: string | null;
    connectors: DeploymentConnector[];
    securityAndComplianceNotes: string | null;
  }[];
  asks: {
    id: string;
    title: string;
    description: string | null;
    kind: string;
    status: string;
    waitingOn: string;
    externalUrl: string | null;
  }[];
  decisions: { id: string; text: string }[];
};

export type Commitment = {
  phrase: string;
  kind: "integration" | "configuration" | "date";
};

const bodyLength = 240;
const perKind = 3;

const common = words(
  `a an and are as at be been but by can could do does for from had has have how
  i if in into is it its just let like may me my need no not of on one or our out
  should so some than that the their them then there these they this to up us
  was we were what when where which who why will with would you your yes okay
  also any about after before call team use using want know think going get got
  make sure well right still here now new`,
);
// Words with something to match on.
const terms = (text: string) =>
  [...words(text)].filter((word) => !common.has(word));

const shared = (spoken: Set<string>, text: string) =>
  terms(text).filter((word) => spoken.has(word));

const networking =
  /\b(private ?link|private endpoint|vpc|vpn|firewall|peering|networking|egress|ingress|allow[- ]?list|connectors?|deployment|production|staging|sandbox|region|on[- ]?prem)\b/i;
const compliance =
  /\b(hipaa|soc ?2|gdpr|pii|phi|compliance|retention|residency|encrypt\w*|audit|security|baa)\b/i;

// Systems and settings that are work of their own when a customer asks for them.
const integrations =
  /\b(okta|scim|saml|sso|salesforce|snowflake|databricks|servicenow|jira|zendesk|pagerduty|datadog|splunk|workday|sharepoint|bigquery|redshift|kafka|kinesis|event ?hubs?|service ?bus|webhooks?|zapier|hubspot|netsuite|sap|oracle|epic|fhir|hl7)\b/gi;
const configurations =
  /\b(custom [a-z]+|on[- ]?prem(?:ises)?|air[- ]?gapped|data residency|private ?link|customer[- ]managed keys?|byok|ip allow[- ]?list(?:ing)?|dedicated (?:cluster|instance|tenant))\b/gi;

const months =
  "january|february|march|april|may|june|july|august|september|october|november|december";
const goLive = new RegExp(
  `\\b(?:go(?:ing)?[- ]live|launch\\w*|in production|roll(?:ing)? ?out|ship\\w*)\\b[^.?!]{0,40}?\\b(?:(${months})(?:\\s+\\d{1,2})?|q[1-4]|(?:next|this) (?:week|month|quarter)|end of (?:the )?(?:week|month|quarter|year|${months})|\\d{4}-\\d{2}-\\d{2})\\b`,
  "i",
);

const compact = (parts: (string | false | null | undefined)[]) => {
  const text = parts.filter(Boolean).join(" · ").replace(/\s+/g, " ");
  return text.length > bodyLength ? `${text.slice(0, bodyLength - 1)}…` : text;
};

const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

function tracker(url: string | null) {
  if (!url) return null;
  if (url.startsWith("https://linear.app/")) return "Linear";
  if (url.startsWith("https://github.com/")) return "GitHub";
  return null;
}

/** Cards for the parts of the graph that the spoken text touches. */
export function contextCards(graph: Graph, spokenText: string): Card[] {
  const spoken = words(spokenText);
  const said = squash(spokenText);
  const names = (value: string) =>
    squash(value).length > 2 && said.includes(squash(value));
  const cards: Card[] = [];

  for (const item of graph.deployments.slice(0, perKind)) {
    const mentioned =
      networking.test(spokenText) ||
      item.connectors.some(
        (connector) => names(connector.name) || names(connector.kind),
      ) ||
      (item.region !== null && names(item.region));
    if (!mentioned) continue;
    cards.push({
      id: `deployment:${item.id}`,
      kind: "deployment",
      title: item.name,
      body: compact([
        `${item.deploymentType}, ${item.environment}`,
        [item.cloudProvider, item.region].filter(Boolean).join(" "),
        item.networkingStack,
        item.connectors
          .map((connector) => `${connector.name} (${connector.status})`)
          .join(", "),
      ]),
    });
  }

  if (compliance.test(spokenText)) {
    const notes = [
      ...graph.useCases.map((item) => item.complianceNotes),
      ...graph.deployments.map((item) => item.securityAndComplianceNotes),
    ].filter(Boolean);
    if (notes.length)
      cards.push({
        id: `compliance:${graph.account.id}`,
        kind: "compliance",
        title: `${graph.account.name} compliance`,
        body: compact([...new Set(notes)]),
      });
  }

  const environment = graph.account.environmentNotes;
  if (environment && shared(spoken, environment).length >= 2)
    cards.push({
      id: `environment:${graph.account.id}`,
      kind: "environment",
      title: `${graph.account.name} environment`,
      body: compact([environment]),
    });

  const closest = <T>(items: T[], text: (item: T) => string) =>
    items
      .map((item) => ({ item, score: shared(spoken, text(item)).length }))
      .filter(({ score }) => score >= 2)
      .sort((a, b) => b.score - a.score)
      .slice(0, perKind)
      .map(({ item }) => item);

  for (const ask of closest(graph.asks, (item) => item.title)) {
    const source = tracker(ask.externalUrl);
    cards.push({
      id: `ask:${ask.id}:${ask.status}`,
      kind: "ask",
      title: ask.title,
      body: compact([
        source ? `${source}: ${ask.status}` : ask.status,
        ask.kind,
        `waiting on ${ask.waitingOn}`,
        ask.description,
      ]),
    });
  }

  for (const decision of closest(graph.decisions, (item) => item.text))
    cards.push({
      id: `decision:${decision.id}`,
      kind: "decision",
      title: "Slack decision",
      body: compact([decision.text]),
    });

  return cards;
}

/** Integrations, settings and go-live dates named in one spoken line. */
export function mentionedCommitments(line: string): Commitment[] {
  const found: Commitment[] = [
    ...[...line.matchAll(integrations)].map(([phrase]) => ({
      phrase,
      kind: "integration" as const,
    })),
    ...[...line.matchAll(configurations)].map(([phrase]) => ({
      phrase,
      kind: "configuration" as const,
    })),
  ];
  const date = goLive.exec(line);
  if (date) found.push({ phrase: date[0], kind: "date" });
  return found;
}

/** Whether the use case, its deployment or an open ask already covers it. */
function covered(graph: Graph, { phrase, kind }: Commitment) {
  if (kind === "date") {
    const month = new RegExp(months, "i").exec(phrase)?.[0].toLowerCase();
    const day = /\b\d{1,2}\b/.exec(phrase)?.[0];
    return graph.useCases.some((item) => {
      if (!item.targetGoLiveDate) return false;
      if (phrase.includes(item.targetGoLiveDate)) return true;
      const target = new Date(`${item.targetGoLiveDate}T00:00:00Z`);
      return (
        month === months.split("|")[target.getUTCMonth()] &&
        (!day || Number(day) === target.getUTCDate())
      );
    });
  }
  const scope = [
    ...graph.useCases.flatMap((item) => [
      item.title,
      item.successCriteria,
      item.promisedIntegrations,
      item.complianceNotes,
    ]),
    ...graph.deployments.flatMap((item) => [
      item.deploymentType,
      item.networkingStack,
      ...item.connectors.flatMap(({ name, kind }) => [name, kind]),
    ]),
    ...graph.asks.flatMap((item) => [item.title, item.description]),
  ]
    .filter(Boolean)
    .join("\n");
  const wanted = terms(phrase);
  const known = words(scope);
  const joined = squash(phrase).replace(/s$/, "");
  return (
    // "private link" and "PrivateLink"; short names would match inside words.
    (joined.length >= 6 && squash(scope).includes(joined)) ||
    (wanted.length > 0 && wanted.every((word) => known.has(word)))
  );
}

export function scopeWarnings(
  graph: Graph,
  commitments: (Commitment & { line: string })[],
): Card[] {
  const useCase = graph.useCases.find((item) => item.id === graph.useCaseId);
  const scope = useCase?.title ?? graph.account.name;
  // Without a use case there is no scope to be outside of.
  if (!graph.useCases.length) return [];
  const flagged: string[] = [];
  return commitments.flatMap((commitment): Card[] => {
    const phrase = commitment.phrase.trim().replace(/\s+/g, " ").slice(0, 60);
    const key = squash(phrase).replace(/s$/, "");
    if (!key || covered(graph, commitment)) return [];
    if (flagged.some((other) => other.includes(key) || key.includes(other)))
      return [];
    flagged.push(key);
    const date = commitment.kind === "date";
    return [
      {
        id: `scope:${useCase?.id ?? graph.account.id}:${key}`,
        kind: "scope",
        title: date ? "New go-live date?" : `Not in scope: ${phrase}`,
        body: compact([
          date
            ? `“${phrase}” differs from the target (${useCase?.targetGoLiveDate ?? "none set"}) for ${scope}.`
            : `${phrase} isn't in the scope of ${scope}.`,
        ]),
        ask: {
          accountId: graph.account.id,
          useCaseId: useCase?.id ?? null,
          title: `${date ? "Confirm go-live" : "Scope"}: ${phrase}`,
          description: `Raised on a live call: “${commitment.line.slice(0, 500)}”`,
          kind:
            commitment.kind === "integration"
              ? "Integration Promise"
              : "Delivery Task",
          waitingOn: "FDE",
          status: "Open",
          priority: "P2",
          tags: ["scope-creep"],
        },
      },
    ];
  });
}
