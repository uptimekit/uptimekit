import type { db } from "@uptimekit/db";
import { sql } from "drizzle-orm";

type TransactionLike = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Hold the monitor until the transaction ends, across all replicas. */
export async function lockMonitor(tx: TransactionLike, monitorId: string) {
    await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${monitorId}, 0))`,
    );
}
