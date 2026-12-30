import { incident } from "@uptimekit/db/schema/incidents";
import { and, gte, isNotNull, isNull, lte, or, sql } from "drizzle-orm";

/** Maintenance also ends when its planned end passes, matching getMaintenanceStatus. */
export function buildEndedFilter(maintenanceOnly: boolean, now = new Date()) {
    return maintenanceOnly
        ? or(isNotNull(incident.endedAt), lte(incident.plannedEndAt, now))
        : isNotNull(incident.endedAt);
}

export function buildCutoffFilter(maintenanceOnly: boolean, cutoff: Date) {
    return or(
        gte(incident.startedAt, cutoff),
        gte(incident.endedAt, cutoff),
        and(
            isNull(incident.endedAt),
            maintenanceOnly
                ? or(
                      isNull(incident.plannedEndAt),
                      gte(incident.plannedEndAt, cutoff),
                  )
                : undefined,
        ),
    );
}

export const effectiveEndAt = sql`coalesce(${incident.endedAt}, ${incident.plannedEndAt})`;
