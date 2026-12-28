import type { AskFields } from "../asks";
import { readJson, type Transport } from "../integration-adapter";
import { linearApiUrl } from "../linear-api";
import { type TrackerAdapter, parseLink, validDate } from "./adapter";
import { matchesSignature } from "./signature";

const stateTypes: Record<AskFields["status"], string> = {
  Open: "unstarted",
  "In Progress": "started",
  Blocked: "started",
  Done: "completed",
  "Won't Do": "canceled",
};

export type LinearIssuePayload = {
  action: "create" | "update" | "remove";
  type: string;
  organizationId?: string;
  actor?: { email?: string };
  data: {
    identifier: string;
    title: string;
    url: string;
    completedAt?: string | null;
    state?: { type: string; name: string };
  };
  updatedFrom?: { stateId?: string };
  webhookTimestamp: number;
};

type IssueState = { id: string; type: string; position: number };
type Client = ReturnType<Transport>;
type LoadClient = () => Promise<Client | undefined>;

function linkKey(url: string) {
  const [workspace, kind, identifier] = parseLink(url, "linear.app") ?? [];
  return kind === "issue" && identifier
    ? `${workspace}/${identifier}`.toLowerCase()
    : null;
}

function graphqlClient({ fetch, token }: Client) {
  const endpoint = linearApiUrl("/graphql").href;
  const authorization =
    token.startsWith("Bearer ") || token.startsWith("lin_api_")
      ? token
      : `Bearer ${token}`;
  return async (query: string, variables: object) => {
    const result = await readJson(
      await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: authorization,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ query, variables }),
        signal: AbortSignal.timeout(10_000),
      }),
    );
    if (result.errors?.length) throw new Error(result.errors[0].message);
    return result.data;
  };
}

export function createLinearAdapter(
  transport: (url: string) => Client | Promise<LoadClient[]>,
): TrackerAdapter {
  return {
    provider: "linear",
    linkKey,
    verifyWebhook(headers, body, secret) {
      if (!matchesSignature(headers.get("linear-signature"), body, secret))
        return false;
      try {
        const { webhookTimestamp } = JSON.parse(body);
        return Math.abs(Date.now() - webhookTimestamp) <= 60_000;
      } catch {
        return false;
      }
    },
    completedItem(_headers, payload) {
      const event = payload as LinearIssuePayload | null;
      // `updatedFrom.stateId` is only present when the workflow state changed.
      if (
        event?.type !== "Issue" ||
        event.action !== "update" ||
        !event.updatedFrom?.stateId ||
        event.data?.state?.type !== "completed"
      )
        return null;
      const { identifier, title, url, completedAt } = event.data;
      const key = linkKey(url);
      return key
        ? {
            key,
            summary: `Linear ${identifier} completed: ${title}\n${url}`,
            completedAt: validDate(completedAt),
            actorEmail: event.actor?.email,
            externalAccountId:
              typeof event.organizationId === "string"
                ? event.organizationId
                : undefined,
          }
        : null;
    },
    async pushStatus(url, status) {
      const key = linkKey(url);
      if (!key) return;
      const available = await transport(url);
      const clients = Array.isArray(available) ? available : [() => available];
      const id = key.split("/")[1].toUpperCase();
      let lookupError: unknown;
      for (const load of clients) {
        let graphql: ReturnType<typeof graphqlClient>;
        let issue;
        try {
          const client = await load();
          if (!client) continue;
          graphql = graphqlClient(client);
          const result = await graphql(
            "query Issue($id: String!) { issue(id: $id) { id url state { type } team { states { nodes { id type position } } } } }",
            { id },
          );
          issue = result?.issue;
        } catch (cause) {
          lookupError ??= cause;
          continue;
        }
        // The same identifier may refer to another organization's issue.
        if (!issue || linkKey(issue.url) !== key) continue;
        const type = stateTypes[status];
        if (issue.state.type === type) return;
        const [state] = (issue.team.states.nodes as IssueState[])
          .filter((node) => node.type === type)
          .sort((a, b) => a.position - b.position);
        if (!state) return;
        const { issueUpdate } = await graphql(
          "mutation IssueUpdate($id: String!, $stateId: String!) { issueUpdate(id: $id, input: { stateId: $stateId }) { success } }",
          { id: issue.id, stateId: state.id },
        );
        if (!issueUpdate.success)
          throw new Error("Linear rejected the update.");
        return;
      }
      if (lookupError) throw lookupError;
    },
  };
}
