import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./schema";
import { demoData } from "./seed-data";
import { getDefaultWorkspaceId } from "./workspaces";

export async function seedDatabase(db: NodePgDatabase<typeof schema>) {
  const data = demoData(new Date());

  await db.transaction(async (tx) => {
    const workspaceId = await getDefaultWorkspaceId(tx);
    await tx.execute(
      sql`SELECT set_config('app.workspace_id', ${workspaceId}, true)`,
    );
    const inWorkspace = <T>(row: T) => ({ ...row, workspaceId });
    await tx
      .insert(schema.users)
      .values(data.users)
      .onConflictDoNothing({ target: schema.users.id });
    await tx
      .insert(schema.workspaceMembers)
      .values(
        data.users.map(({ id: userId }) => ({
          workspaceId,
          userId,
          role: "member" as const,
        })),
      )
      .onConflictDoNothing({
        target: [
          schema.workspaceMembers.workspaceId,
          schema.workspaceMembers.userId,
        ],
      });
    await tx
      .insert(schema.accounts)
      .values(data.accounts.map(inWorkspace))
      .onConflictDoNothing({ target: schema.accounts.id });
    await tx
      .insert(schema.deployments)
      .values(data.deployments.map(inWorkspace))
      .onConflictDoNothing({ target: schema.deployments.id });
    await tx
      .insert(schema.useCases)
      .values(data.useCases.map(inWorkspace))
      .onConflictDoNothing({ target: schema.useCases.id });
    await tx
      .insert(schema.contacts)
      .values(data.contacts.map(inWorkspace))
      .onConflictDoNothing({ target: schema.contacts.id });
    await tx
      .insert(schema.asks)
      .values(data.asks.map(inWorkspace))
      .onConflictDoNothing({ target: schema.asks.id });
    await tx
      .insert(schema.activities)
      .values(data.activities.map(inWorkspace))
      .onConflictDoNothing({ target: schema.activities.id });
  });
}
