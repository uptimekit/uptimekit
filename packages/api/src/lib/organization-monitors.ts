import { ORPCError } from "@orpc/server";
import { db } from "@uptimekit/db";
import { monitor } from "@uptimekit/db/schema/monitors";
import { and, eq, inArray } from "drizzle-orm";

/** Load the given monitors, rejecting ids that belong to another organization. */
export async function getOrganizationMonitorsOrThrow(
    organizationId: string,
    monitorIds: string[],
) {
    const uniqueIds = [...new Set(monitorIds)];
    if (uniqueIds.length === 0) return [];

    const rows = await db
        .select({ id: monitor.id, type: monitor.type })
        .from(monitor)
        .where(
            and(
                eq(monitor.organizationId, organizationId),
                inArray(monitor.id, uniqueIds),
            ),
        );

    if (rows.length !== uniqueIds.length) {
        throw new ORPCError("BAD_REQUEST", {
            message:
                "One or more monitors do not belong to the active organization",
        });
    }

    return rows;
}
