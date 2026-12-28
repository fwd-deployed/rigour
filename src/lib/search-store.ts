import {
  and,
  asc,
  desc,
  eq,
  ilike,
  isNull,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import { withActiveWorkspaceDb } from "@/db/workspaces";
import { accounts, asks, contacts, deployments, useCases } from "@/db/schema";
import type { SearchResults } from "./search";

const limit = 5;

export function searchPattern(query: string) {
  return `%${query.replace(/[\\%_]/g, "\\$&")}%`;
}

export async function searchWorkspace(query: string): Promise<SearchResults> {
  return withActiveWorkspaceDb(async (db) => {
    const pattern = searchPattern(query);
    const active = isNull(accounts.archivedAt);
    const [accountRows, useCaseRows, deploymentRows, contactRows, askRows] =
      await Promise.all([
        db
          .select({
            id: accounts.id,
            label: accounts.name,
            subtitle: accounts.industry,
          })
          .from(accounts)
          .where(
            and(
              active,
              query
                ? or(
                    ilike(accounts.name, pattern),
                    ilike(accounts.industry, pattern),
                  )
                : undefined,
            ),
          )
          .orderBy(desc(accounts.updatedAt), asc(accounts.id))
          .limit(limit),
        db
          .select({
            id: useCases.id,
            label: useCases.title,
            subtitle: accounts.name,
          })
          .from(useCases)
          .innerJoin(accounts, eq(useCases.accountId, accounts.id))
          .where(
            and(
              active,
              query
                ? or(
                    ilike(useCases.title, pattern),
                    ilike(useCases.successCriteria, pattern),
                    ilike(sql`${useCases.targetGoLiveDate}::text`, pattern),
                  )
                : notInArray(useCases.stage, ["Paused", "Handover"]),
            ),
          )
          .orderBy(desc(useCases.updatedAt), asc(useCases.id))
          .limit(limit),
        db
          .select({
            id: deployments.id,
            label: deployments.name,
            subtitle: accounts.name,
          })
          .from(deployments)
          .innerJoin(accounts, eq(deployments.accountId, accounts.id))
          .where(
            and(active, query ? ilike(deployments.name, pattern) : undefined),
          )
          .orderBy(desc(deployments.updatedAt), asc(deployments.id))
          .limit(limit),
        query
          ? db
              .select({
                id: contacts.id,
                label: contacts.name,
                subtitle: accounts.name,
                role: contacts.roleTitle,
                accountId: accounts.id,
              })
              .from(contacts)
              .innerJoin(accounts, eq(contacts.accountId, accounts.id))
              .where(
                and(
                  active,
                  or(
                    ilike(contacts.name, pattern),
                    ilike(contacts.roleTitle, pattern),
                    ilike(contacts.email, pattern),
                  ),
                ),
              )
              .orderBy(desc(contacts.updatedAt), asc(contacts.id))
              .limit(limit)
          : [],
        query
          ? db
              .select({
                id: asks.id,
                label: asks.title,
                subtitle: accounts.name,
                accountId: accounts.id,
                useCaseId: asks.useCaseId,
              })
              .from(asks)
              .innerJoin(accounts, eq(asks.accountId, accounts.id))
              .where(and(active, ilike(asks.title, pattern)))
              .orderBy(desc(asks.updatedAt), asc(asks.id))
              .limit(limit)
          : [],
      ]);

    return {
      accounts: accountRows.map((row) => ({
        ...row,
        href: `/accounts/${row.id}`,
      })),
      useCases: useCaseRows.map((row) => ({
        ...row,
        href: `/use-cases/${row.id}`,
      })),
      deployments: deploymentRows.map((row) => ({
        ...row,
        href: `/deployments/${row.id}`,
      })),
      contacts: contactRows.map(({ id, label, subtitle, role, accountId }) => ({
        id,
        label,
        subtitle: role ? `${subtitle}, ${role}` : subtitle,
        href: `/accounts/${accountId}#contact-${id}`,
      })),
      asks: askRows.map(({ id, label, subtitle, accountId, useCaseId }) => ({
        id,
        label,
        subtitle,
        href: `${useCaseId ? `/use-cases/${useCaseId}` : `/accounts/${accountId}`}?tab=asks#ask-${id}`,
      })),
    };
  });
}
