import { and, eq, gt, isNull, lte } from "drizzle-orm";
import {
  accounts,
  calendarEvents,
  useCases,
  users,
  workspaceMembers,
} from "@/db/schema";
import {
  runDetached,
  resolveWorkspaceId,
  withActiveWorkspaceDb,
  withWorkspaceDb,
} from "@/db/workspaces";
import { appLink, slackAdapter, slackText } from "../slack-adapter";
import { deliverOnce } from "../slack-deliveries";
import { getSlackConnection, listSlackConnections } from "../slack-store";
import { type Brief, preCallBrief, triageBrief } from "./content";

export const preCallLeadMinutes = 15;

export function formatBrief({ title, sections }: Brief) {
  return [
    `*${slackText(title)}*`,
    ...sections.flatMap(({ heading, items }) => [
      "",
      `*${heading}*`,
      ...(items.length
        ? items.map(
            ({ text, url }) =>
              `• ${slackText(text)}${url ? ` ${appLink(url, "open")}` : ""}`,
          )
        : ["• None"]),
    ]),
  ].join("\n");
}

// Direct messages the workspace member with this email, if there is one.
async function slackRecipient(email: string) {
  let failure: unknown;
  let searched = false;
  for (const { id } of await listSlackConnections()) {
    // A revoked installation must not hide a working one.
    try {
      const connection = await getSlackConnection({ id });
      if (!connection) continue;
      const slack = slackAdapter(connection.token, connection.teamId);
      const member = await slack.findMember(email);
      searched = true;
      if (member) return (text: string) => slack.postMessage(member, text);
    } catch (cause) {
      failure = cause;
    }
  }
  // Fails only when no workspace could be searched.
  if (failure && !searched) throw failure;
}

/** False when no connected Slack workspace has a member with this email. */
export async function sendBrief(brief: Brief, email: string) {
  const send = await slackRecipient(email);
  await send?.(formatBrief(brief));
  return Boolean(send);
}

async function sendOnce(key: string, email: string, brief: Brief) {
  const workspaceId = await withActiveWorkspaceDb(async () =>
    resolveWorkspaceId(),
  );
  // Commit each receipt independently so retries don't resend earlier briefs.
  return runDetached(() =>
    withWorkspaceDb(workspaceId, async () => {
      const send = await slackRecipient(email);
      if (!send) return false;
      return deliverOnce(key, () => send(formatBrief(brief)));
    }),
  );
}

function workspaceTeam() {
  return withActiveWorkspaceDb(async (db) =>
    db
      .select({ id: users.id, email: users.email })
      .from(users)
      .innerJoin(
        workspaceMembers,
        and(
          eq(workspaceMembers.userId, users.id),
          eq(workspaceMembers.workspaceId, resolveWorkspaceId()),
        ),
      ),
  );
}

/** Briefs for calls starting soon: attendees on the team, else the owner. */
export async function sendDuePreCallBriefs(now = new Date()) {
  const due = await withActiveWorkspaceDb(async (db) =>
    db
      .select({
        event: calendarEvents,
        accountOwner: accounts.fdeOwnerId,
        useCaseOwner: useCases.fdeOwnerId,
      })
      .from(calendarEvents)
      .innerJoin(accounts, eq(calendarEvents.accountId, accounts.id))
      .leftJoin(useCases, eq(calendarEvents.useCaseId, useCases.id))
      .where(
        and(
          isNull(accounts.archivedAt),
          gt(calendarEvents.startsAt, now),
          lte(
            calendarEvents.startsAt,
            new Date(+now + preCallLeadMinutes * 60_000),
          ),
        ),
      ),
  );
  if (!due.length) return 0;
  const team = await workspaceTeam();
  let sent = 0;
  for (const { event, accountOwner, useCaseOwner } of due) {
    const attending = team.filter((user) =>
      event.attendeeEmails.includes(user.email.toLowerCase()),
    );
    const recipients = attending.length
      ? attending
      : team.filter((user) => user.id === (useCaseOwner ?? accountOwner));
    const brief = await preCallBrief(event.id, now);
    if (!brief) continue;
    for (const user of recipients) {
      const key = `precall:${event.externalId}:${event.startsAt.toISOString()}:${user.id}`;
      if (await sendOnce(key, user.email, brief)) sent++;
    }
  }
  return sent;
}

/** Once per Monday (UTC), to every Rigour user found in Slack. */
export async function sendMondayTriage(now = new Date(), hour = 8) {
  if (now.getUTCDay() !== 1 || now.getUTCHours() < hour) return 0;
  const team = await workspaceTeam();
  const brief = await triageBrief(now);
  let sent = 0;
  for (const user of team) {
    const key = `triage:${now.toISOString().slice(0, 10)}:${user.id}`;
    if (await sendOnce(key, user.email, brief)) sent++;
  }
  return sent;
}
