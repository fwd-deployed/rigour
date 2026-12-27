import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./schema";
import { demoData } from "./seed-data";

export async function seedDatabase(db: NodePgDatabase<typeof schema>) {
  const data = demoData(new Date());

  await db.transaction(async (tx) => {
    await tx
      .insert(schema.users)
      .values(data.users)
      .onConflictDoNothing({ target: schema.users.id });
    await tx
      .insert(schema.accounts)
      .values(data.accounts)
      .onConflictDoNothing({ target: schema.accounts.id });
    await tx
      .insert(schema.deployments)
      .values(data.deployments)
      .onConflictDoNothing({ target: schema.deployments.id });
    await tx
      .insert(schema.useCases)
      .values(data.useCases)
      .onConflictDoNothing({ target: schema.useCases.id });
    await tx
      .insert(schema.contacts)
      .values(data.contacts)
      .onConflictDoNothing({ target: schema.contacts.id });
    await tx
      .insert(schema.asks)
      .values(data.asks)
      .onConflictDoNothing({ target: schema.asks.id });
    await tx
      .insert(schema.activities)
      .values(data.activities)
      .onConflictDoNothing({ target: schema.activities.id });
  });
}
