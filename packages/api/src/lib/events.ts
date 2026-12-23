import { appEventOutbox, db } from "@uptimekit/db";
import { type SQL, sql } from "drizzle-orm";
import type { PgInsertValue } from "drizzle-orm/pg-core";
import type { MonitorTimeseriesOutboxPayload } from "../pkg/worker/timeseries-payload";

export const APP_EVENT_CHANNEL = "uptimekit_app_events";

export interface AppEvents {
    "incident.created": {
        incidentId: string;
        organizationId: string;
        title: string;
        description?: string | null;
        severity: "minor" | "major" | "critical" | "maintenance";
    };
    "incident.updated": {
        incidentId: string;
        organizationId: string;
        title: string;
        description?: string | null;
        severity: "minor" | "major" | "critical" | "maintenance";
    };
    "incident.acknowledged": {
        incidentId: string;
        organizationId: string;
        title: string;
        description?: string | null;
        severity: "minor" | "major" | "critical" | "maintenance";
        userId?: string | null;
    };
    "incident.resolved": {
        incidentId: string;
        organizationId: string;
        title: string;
        description?: string | null;
        severity: "minor" | "major" | "critical" | "maintenance";
        // Snapshot of the resolved timeline, so delayed or retried deliveries
        // don't read timestamps that changed after this resolution.
        startedAt: string;
        resolvedAt: string;
    };
    "incident.comment_added": {
        incidentId: string;
        organizationId: string;
        title: string;
        message: string;
        severity: "minor" | "major" | "critical" | "maintenance";
        userId?: string | null;
    };
    "incident.merged": {
        incidentId: string;
        organizationId: string;
        title: string;
        description?: string | null;
        severity: "minor" | "major" | "critical" | "maintenance";
        sourceIncidentIds: string[];
    };
    "incident.deleted": {
        incidentId: string;
        organizationId: string;
        title: string;
        severity: "minor" | "major" | "critical" | "maintenance";
    };
    "monitor.ssl.expiring": {
        monitorId: string;
        organizationId: string;
        monitorName: string;
        domain: string;
        issuer?: string;
        validFrom?: string;
        validTo?: string;
        daysUntilExpiry: number;
        isValid: boolean;
        error?: string;
        threshold: number;
    };
    "monitor.timeseries.persist": MonitorTimeseriesOutboxPayload;
}

export interface WorkerOfflineEventPayload {
    title: string;
    description: string;
    workers: Array<{
        id: string;
        name: string;
        location: string;
        lastHeartbeat: string;
    }>;
    detectedAt: string;
}

export type AppEventName = keyof AppEvents;
export type AppEventPayload<K extends AppEventName> = AppEvents[K];
export type IntegrationEventName =
    | AppEventName
    | "integration.test"
    | "worker.offline";

export interface PersistedAppEvent<K extends AppEventName = AppEventName> {
    id: string;
    eventName: K;
    organizationId: string;
    payload: AppEvents[K];
    attempts: number;
    /** An earlier attempt ran to the end and reported a failure. */
    previouslyFailed?: boolean;
    createdAt: Date;
    availableAt: Date;
}

export type AppEventWriteClient = {
    execute: (query: SQL) => Promise<unknown>;
    insert: (table: typeof appEventOutbox) => {
        values: (
            value: PgInsertValue<typeof appEventOutbox>,
        ) => Promise<unknown>;
    };
};

interface PublishAppEventOptions {
    id?: string;
    tx?: AppEventWriteClient;
    /** Leave the event to the periodic sweep, after at least this long. */
    delaySeconds?: number;
}

/**
 * Incident events keep the status pages the incident is on right now. Delivery
 * happens later, when a page may have been unlinked or the incident merged.
 */
function getStoredPayload(payload: AppEvents[AppEventName]) {
    if (!("incidentId" in payload)) {
        return payload as unknown as Record<string, unknown>;
    }

    return sql`${JSON.stringify(payload)}::jsonb || jsonb_build_object(
        'statusPageIds',
        (
            select coalesce(jsonb_agg(status_page_id), '[]'::jsonb)
            from incident_status_page
            where incident_id = ${payload.incidentId}
        )
    )`;
}

export async function publishAppEvent<K extends AppEventName>(
    eventName: K,
    payload: AppEvents[K],
    options: PublishAppEventOptions = {},
) {
    const id = options.id ?? crypto.randomUUID();
    const client = options.tx ?? db;

    await client.insert(appEventOutbox).values({
        id,
        eventName,
        organizationId: payload.organizationId,
        payload: getStoredPayload(payload),
        // now() is the same for a whole transaction, which would hide the order
        // of events published in one.
        createdAt: sql`clock_timestamp()`,
        ...(options.delaySeconds
            ? {
                  availableAt: sql`now() + ${options.delaySeconds} * interval '1 second'`,
              }
            : {}),
    });

    if (options.delaySeconds) {
        return { id };
    }

    await client.execute(sql`select pg_notify(${APP_EVENT_CHANNEL}, ${id})`);

    return { id };
}
