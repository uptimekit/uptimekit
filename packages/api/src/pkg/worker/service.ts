import { createHash } from "node:crypto";
import { db } from "@uptimekit/db";
import {
    incident,
    incidentActivity,
    incidentMonitor,
    incidentStatusPage,
} from "@uptimekit/db/schema/incidents";
import { monitor } from "@uptimekit/db/schema/monitors";
import {
    statusPage,
    statusPageMonitor,
} from "@uptimekit/db/schema/status-pages";
import { worker } from "@uptimekit/db/schema/workers";
import { and, desc, eq, gt, isNull, lte, ne, or, sql } from "drizzle-orm";
import { type AppEventPayload, publishAppEvent } from "../../lib/events";
import { toWorkerMonitorConfig } from "../../lib/monitor-config";
import {
    getLatestMonitorLocationStatuses,
    type MonitorLocationStatus,
    recordMonitorLocationStatuses,
} from "../../lib/monitor-location-state";
import { lockMonitor } from "../../lib/monitor-lock";
import {
    type AutomaticIncidentOpenEvaluation,
    type ConfiguredWorkerStateResult,
    getAggregateMonitorStatus,
    getConfiguredWorkerStates,
    getEffectiveMonitorWorkers,
    getEffectiveWorkersForMonitors,
    getReportingWorkerIds,
    getWorkerStatusSince,
    isAutomaticIncidentOpenEligible,
    isAutomaticIncidentResolveEligible,
    normalizeMonitorStatus,
    type WorkerStatusSnapshot,
} from "../../lib/monitor-status";
import { deleteAppEvent } from "../notifications";
import {
    getMonitorEventMetadata,
    invalidateMonitorEventMetadataCache,
    type MonitorEventConfig,
    setMonitorEventMetadata,
} from "./monitor-event-cache";
import {
    enqueueMonitorTimeseriesPersistence,
    persistMonitorTimeseriesPayload,
} from "./timeseries-outbox";
import type {
    MonitorTimeseriesOutboxPayload,
    MonitorTimeseriesPersistencePayload,
} from "./timeseries-payload";

// Types
export interface HTTPTimings {
    dnsLookup?: number;
    tcpConnect?: number;
    tlsHandshake?: number;
    ttfb?: number;
    transfer?: number;
    total?: number;
}

export interface MonitorEvent {
    /** Optional source id. When absent, the API derives a retry-stable id. */
    id?: string;
    monitorId: string;
    status: "up" | "down" | "degraded" | "maintenance" | "pending";
    latency: number;
    timestamp: string | Date | number;
    statusCode?: number;
    error?: string;
    location?: string;
    timings?: HTTPTimings;
}

interface MonitorChangeInsert {
    id: string;
    monitorId: string;
    status: string;
    timestamp: Date;
    location?: string | null;
}

interface ProcessedMonitorEventGroup {
    organizationId: string | null;
    changesToInsert: MonitorChangeInsert[];
    incidentsToInsert: (typeof incident.$inferInsert)[];
    incidentUpdatesToApply: IncidentUpdate[];
    incidentMonitorsToInsert: (typeof incidentMonitor.$inferInsert)[];
    incidentStatusPagesToInsert: (typeof incidentStatusPage.$inferInsert)[];
    activitiesToInsert: (typeof incidentActivity.$inferInsert)[];
    eventsToDispatch: WorkerIncidentEventDispatch[];
    locationStatuses: MonitorLocationStatus[];
}

interface ProcessedMonitorEventBatch {
    processed: ProcessedMonitorEventGroup;
    monitorEvents: MonitorEvent[];
    timeseriesOutboxId: string | null;
}

interface IncidentUpdate {
    id: string;
    values: Partial<typeof incident.$inferInsert>;
}

type WorkerIncidentEventDispatch =
    | {
          event: "incident.created";
          payload: AppEventPayload<"incident.created">;
      }
    | {
          event: "incident.resolved";
          payload: AppEventPayload<"incident.resolved">;
      };

const monitorEventLocks = new Map<string, Promise<void>>();
const MONITOR_GROUP_CONCURRENCY = 4;
type TransactionLike = Parameters<Parameters<typeof db.transaction>[0]>[0];
type AutomaticIncidentTriggerStatus = "down" | "degraded";
type EffectiveMonitorWorkers = Awaited<
    ReturnType<typeof getEffectiveMonitorWorkers>
>;

const UUID_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function createDeterministicUuid(value: string) {
    const bytes = createHash("sha256").update(value).digest();
    bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
    bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;

    const hex = bytes.toString("hex");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(
        12,
        16,
    )}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Return the time-series identity for a worker event.
 *
 * Worker retries resend the same payload, so this must not depend on a
 * request attempt or on the relational transaction result. Source ids are
 * preferred; older workers do not send one, so their event fields form a
 * deterministic fallback identity.
 */
function getStableMonitorEventId(event: MonitorEvent, workerId: string) {
    const sourceId = event.id?.trim();
    if (sourceId) {
        return UUID_PATTERN.test(sourceId)
            ? sourceId.toLowerCase()
            : createDeterministicUuid(
                  [
                      "uptimekit-monitor-event",
                      workerId,
                      event.monitorId,
                      sourceId,
                  ].join("\u001f"),
              );
    }

    const parsedTimestamp = new Date(event.timestamp);
    const timestamp = Number.isNaN(parsedTimestamp.getTime())
        ? String(event.timestamp)
        : parsedTimestamp.toISOString();
    const eventLocation = event.location || workerId;

    return createDeterministicUuid(
        [
            "uptimekit-monitor-event",
            workerId,
            event.monitorId,
            eventLocation,
            timestamp,
            event.status,
            event.latency,
            event.statusCode ?? "",
            event.error ?? "",
            event.timings?.dnsLookup ?? "",
            event.timings?.tcpConnect ?? "",
            event.timings?.tlsHandshake ?? "",
            event.timings?.ttfb ?? "",
            event.timings?.transfer ?? "",
        ].join("\u001f"),
    );
}

function getAutomaticIncidentTitle(
    monitorName: string,
    triggerStatus: AutomaticIncidentTriggerStatus,
) {
    return triggerStatus === "degraded"
        ? `Monitor ${monitorName} is degraded`
        : `Monitor ${monitorName} is down`;
}

function getAutomaticIncidentSeverity(
    triggerStatus: AutomaticIncidentTriggerStatus,
) {
    return triggerStatus === "degraded" ? "minor" : "major";
}

function getAutomaticIncidentDescription(input: {
    monitorName: string;
    triggerStatus: AutomaticIncidentTriggerStatus;
    reason: string | null;
    error?: string;
}) {
    const summary =
        input.triggerStatus === "degraded"
            ? `Monitor ${input.monitorName} is degraded.`
            : `Monitor ${input.monitorName} is down.`;
    const details = [summary];

    if (input.reason) {
        details.push(`Reason: ${input.reason}`);
    }

    details.push(`Last failure: ${input.error || "Unknown error"}`);

    return details.join("\n\n");
}

function getAutomaticIncidentOpenedMessage(input: {
    triggerStatus: AutomaticIncidentTriggerStatus;
    reason: string | null;
}) {
    const statusText = input.triggerStatus === "degraded" ? "degraded" : "down";
    const details = [
        `Incident opened automatically. Monitor is ${statusText}.`,
    ];

    if (input.reason) {
        details.push(input.reason);
    }

    return details.join(" ");
}

function getAutomaticIncidentEscalatedMessage(input: {
    reason: string | null;
    error?: string;
    workerLabel: string;
    isEscalation: boolean;
}) {
    const details = [
        input.isEscalation
            ? "Incident escalated automatically. Monitor is down."
            : "Monitor is still down.",
    ];

    if (input.reason) {
        details.push(input.reason);
    }

    details.push(
        `Last failure: ${input.error || "unknown error"}. (Worker: ${input.workerLabel})`,
    );

    return details.join(" ");
}

// Compare the reporting worker's own down state rather than the reason text, which truncates
// to the first three workers and would hide changes beyond them.
export function hasFailingWorkersChanged(
    previousStatus: string | undefined,
    nextStatus: string,
) {
    const wasDown =
        previousStatus !== undefined &&
        normalizeMonitorStatus(previousStatus) === "down";
    return wasDown !== (normalizeMonitorStatus(nextStatus) === "down");
}

export async function mapWithConcurrency<T, R>(
    items: T[],
    concurrency: number,
    fn: (item: T) => Promise<R>,
): Promise<R[]> {
    const results = new Array<R>(items.length);
    let nextIndex = 0;

    const runNext = async (): Promise<void> => {
        while (nextIndex < items.length) {
            const index = nextIndex++;
            results[index] = await fn(items[index] as T);
        }
    };

    await Promise.all(
        Array.from({ length: Math.min(concurrency, items.length) }, runNext),
    );

    return results;
}

async function withMonitorEventLock<T>(
    monitorId: string,
    fn: (tx: TransactionLike) => Promise<T>,
    afterCommit?: (result: T) => Promise<void>,
) {
    const previous = monitorEventLocks.get(monitorId) ?? Promise.resolve();
    let releaseCurrentLock: () => void = () => {};
    const current = new Promise<void>((resolve) => {
        releaseCurrentLock = resolve;
    });
    const tail = previous.catch(() => undefined).then(() => current);
    monitorEventLocks.set(monitorId, tail);

    await previous.catch(() => undefined);

    try {
        const result = await db.transaction(async (tx) => {
            await lockMonitor(tx, monitorId);
            return fn(tx);
        });

        if (afterCommit) {
            await afterCommit(result);
        }

        return result;
    } finally {
        releaseCurrentLock();
        if (monitorEventLocks.get(monitorId) === tail) {
            monitorEventLocks.delete(monitorId);
        }
    }
}

async function persistProcessedMonitorEventGroup(input: {
    processed: ProcessedMonitorEventGroup;
    tx: TransactionLike;
}) {
    const { processed, tx } = input;

    await recordMonitorLocationStatuses(processed.locationStatuses, {
        database: tx,
    });

    if (processed.incidentsToInsert.length > 0) {
        await tx.insert(incident).values(processed.incidentsToInsert);
    }

    for (const update of processed.incidentUpdatesToApply) {
        await tx
            .update(incident)
            .set(update.values)
            .where(eq(incident.id, update.id));
    }

    if (processed.incidentMonitorsToInsert.length > 0) {
        await tx
            .insert(incidentMonitor)
            .values(processed.incidentMonitorsToInsert);
    }

    if (processed.incidentStatusPagesToInsert.length > 0) {
        await tx
            .insert(incidentStatusPage)
            .values(processed.incidentStatusPagesToInsert);
    }

    if (processed.activitiesToInsert.length > 0) {
        await tx.insert(incidentActivity).values(processed.activitiesToInsert);
    }

    for (const eventToDispatch of processed.eventsToDispatch) {
        if (eventToDispatch.event === "incident.created") {
            await publishAppEvent("incident.created", eventToDispatch.payload, {
                tx,
            });
            continue;
        }

        await publishAppEvent("incident.resolved", eventToDispatch.payload, {
            tx,
        });
    }
}

async function persistProcessedMonitorEventTimeSeries(input: {
    changesToInsert: MonitorChangeInsert[];
    monitorEvents: MonitorEvent[];
    workerId: string;
}) {
    await persistMonitorTimeseriesPayload(
        toMonitorTimeseriesPersistencePayload(input),
    );
}

function toMonitorTimeseriesPersistencePayload(input: {
    changesToInsert: MonitorChangeInsert[];
    monitorEvents: MonitorEvent[];
    workerId: string;
}): MonitorTimeseriesPersistencePayload {
    return {
        workerId: input.workerId,
        changesToInsert: input.changesToInsert.map((change) => ({
            id: change.id,
            monitorId: change.monitorId,
            status: change.status,
            timestamp: change.timestamp.toISOString(),
            location: change.location,
        })),
        monitorEvents: input.monitorEvents.map((event) => ({
            id: getStableMonitorEventId(event, input.workerId),
            monitorId: event.monitorId,
            status: event.status,
            latency: event.latency,
            timestamp: new Date(event.timestamp).toISOString(),
            statusCode: event.statusCode,
            error: event.error,
            location: event.location || input.workerId,
            dnsLookup: event.timings?.dnsLookup,
            tcpConnect: event.timings?.tcpConnect,
            tlsHandshake: event.timings?.tlsHandshake,
            ttfb: event.timings?.ttfb,
            transfer: event.timings?.transfer,
        })),
    };
}

async function enqueueProcessedMonitorEventGroup(input: {
    processed: ProcessedMonitorEventGroup;
    monitorEvents: MonitorEvent[];
    workerId: string;
    tx: TransactionLike;
}): Promise<string | null> {
    const { processed, monitorEvents, workerId, tx } = input;
    if (!processed.organizationId) {
        return null;
    }

    const payload = {
        organizationId: processed.organizationId,
        ...toMonitorTimeseriesPersistencePayload({
            changesToInsert: processed.changesToInsert,
            monitorEvents,
            workerId,
        }),
    } satisfies MonitorTimeseriesOutboxPayload;

    const { id } = await enqueueMonitorTimeseriesPersistence(payload, { tx });
    return id;
}

async function persistProcessedMonitorEventBatch(input: {
    groups: ProcessedMonitorEventBatch[];
    workerId: string;
}) {
    const { workerId } = input;
    // Groups without an organization were rejected (unknown monitor or a
    // worker that is not assigned to it) and must not reach the time series.
    const groups = input.groups.filter(
        ({ processed }) => processed.organizationId !== null,
    );

    await persistProcessedMonitorEventTimeSeries({
        changesToInsert: groups.flatMap(
            ({ processed }) => processed.changesToInsert,
        ),
        monitorEvents: groups.flatMap(({ monitorEvents }) => monitorEvents),
        workerId,
    });

    await Promise.all(
        groups
            .map(({ timeseriesOutboxId }) => timeseriesOutboxId)
            .filter((id): id is string => id !== null)
            .map((id) => deleteAppEvent(id)),
    );
}

export {
    type AutomaticIncidentOpenEvaluation,
    type ConfiguredWorkerStateResult,
    getConfiguredWorkerStates,
    getStableMonitorEventId,
    isAutomaticIncidentOpenEligible,
    isAutomaticIncidentResolveEligible,
    type WorkerStatusSnapshot,
};

/**
 * Retrieve active monitors assigned to the given worker location and return their runtime configuration.
 *
 * @param workerLocation - The worker location identifier used to filter monitors whose `locations` include this value
 * @returns An array of monitor configuration objects containing: `id`, `type`, `url` (defaults to `""`), `hostname` (defaults to `""`), `port` (defaults to `0`), `resolverServers`, `recordType`, `interval`, `timeout`, `method` (defaults to `"GET"`), `headers` (defaults to `{}`), `body`, `acceptedStatusCodes`, `keyword`, `jsonPath`, `expectedValue`, `checkSsl` (defaults to `true`), and `sslCertExpiryNotificationDays` (defaults to `30`)
 */
export async function getMonitorsForWorker(workerId: string) {
    const workerRecord = await db.query.worker.findFirst({
        where: eq(worker.id, workerId),
        columns: {
            location: true,
        },
    });

    if (!workerRecord) {
        return [];
    }

    const assignedActiveMonitors = await db.query.monitor.findMany({
        where: and(
            eq(monitor.active, true),
            or(
                sql`${monitor.workerIds} @> ${JSON.stringify([workerId])}::jsonb`,
                and(
                    sql`${monitor.workerIds} = '[]'::jsonb`,
                    sql`${monitor.locations} @> ${JSON.stringify([workerRecord.location])}::jsonb`,
                ),
            ),
        ),
        columns: {
            id: true,
            type: true,
            interval: true,
            timeout: true,
            retries: true,
            retryInterval: true,
            config: true,
        },
    });

    return assignedActiveMonitors.map((m) => ({
        id: m.id,
        type: m.type,
        interval: m.interval,
        timeout: m.timeout,
        retries: m.retries,
        retryInterval: m.retryInterval,
        ...toWorkerMonitorConfig(m.config),
    }));
}

/**
 * Process a batch of monitor events for a given worker location, persisting monitor changes, creating or resolving incidents, recording incident activities, and storing raw events.
 *
 * @param events - Array of monitor events to process
 * @param workerLocation - Worker location used as the event location when an event does not include one
 * @returns An object with `success: true` and `count` equal to the number of processed events
 */
export async function processMonitorEvents(
    events: MonitorEvent[],
    workerId: string,
) {
    const eventsWithStableIds = events.map((event) => ({
        ...event,
        id: getStableMonitorEventId(event, workerId),
    }));

    // Group events by monitor
    const eventsByMonitor = new Map<string, MonitorEvent[]>();
    for (const event of eventsWithStableIds) {
        const list = eventsByMonitor.get(event.monitorId) || [];
        list.push(event);
        eventsByMonitor.set(event.monitorId, list);
    }

    // Groups touch disjoint monitors and each holds its own monitor lock, so
    // they can run side by side; the cap keeps one batch from monopolizing
    // the shared connection pool.
    const processedGroups = await mapWithConcurrency(
        [...eventsByMonitor.entries()],
        MONITOR_GROUP_CONCURRENCY,
        async ([
            monitorId,
            monitorEvents,
        ]): Promise<ProcessedMonitorEventBatch> => {
            const groupResult = await withMonitorEventLock(
                monitorId,
                async (tx) => {
                    const processedGroup = await processMonitorEventGroup({
                        monitorId,
                        monitorEvents,
                        workerId,
                        tx,
                    });

                    await persistProcessedMonitorEventGroup({
                        processed: processedGroup,
                        tx,
                    });

                    // Keep the relational result and its time-series recovery
                    // record in the same transaction so a process crash cannot
                    // commit one without the other.
                    const timeseriesOutboxId =
                        await enqueueProcessedMonitorEventGroup({
                            processed: processedGroup,
                            monitorEvents,
                            workerId,
                            tx,
                        });

                    return { processedGroup, timeseriesOutboxId };
                },
            );

            return {
                processed: groupResult.processedGroup,
                monitorEvents,
                timeseriesOutboxId: groupResult.timeseriesOutboxId,
            };
        },
    );

    await persistProcessedMonitorEventBatch({
        groups: processedGroups,
        workerId,
    });

    return { success: true, count: events.length };
}

function getLatestReportTime(statuses: MonitorLocationStatus[]) {
    return new Date(
        Math.max(...statuses.map((status) => status.timestamp.getTime())),
    );
}

/**
 * An incident merged from several monitors ends when the last of them recovers,
 * each by the same rules as on its own. Monitors that cannot recover because
 * nothing checks them are left out.
 *
 * Reports of the linked monitors are processed side by side, so the incident is
 * locked: only one of them resolves it, and each sees what the other stored.
 */
async function getSharedIncidentState(input: {
    activeIncident: { id: string };
    monitorId: string;
    eventTime: Date;
    tx: TransactionLike;
}): Promise<"recovered" | "ongoing" | "closed"> {
    const { activeIncident, monitorId, eventTime, tx } = input;

    // Opened earlier in this batch, so it is not stored yet and has one monitor.
    const [stored] = await tx
        .select({ endedAt: incident.endedAt })
        .from(incident)
        .where(eq(incident.id, activeIncident.id))
        .for("update");
    if (!stored) {
        return "recovered";
    }
    if (stored.endedAt) {
        return "closed";
    }

    const otherMonitors = await tx
        .select({
            id: monitor.id,
            workerIds: monitor.workerIds,
            locations: monitor.locations,
            interval: monitor.interval,
            timeout: monitor.timeout,
            retries: monitor.retries,
            retryInterval: monitor.retryInterval,
            incidentRecoveryDuration: monitor.incidentRecoveryDuration,
        })
        .from(incidentMonitor)
        .innerJoin(monitor, eq(incidentMonitor.monitorId, monitor.id))
        .where(
            and(
                eq(incidentMonitor.incidentId, activeIncident.id),
                ne(incidentMonitor.monitorId, monitorId),
                eq(monitor.active, true),
            ),
        );
    if (otherMonitors.length === 0) {
        return "recovered";
    }

    const workersByMonitorId = await getEffectiveWorkersForMonitors(
        otherMonitors,
        { database: tx },
    );
    // Read only: storing rows of a monitor whose lock is not held can deadlock.
    const latestStatuses = await getLatestMonitorLocationStatuses(
        otherMonitors.map(({ id }) => id),
        { database: tx, seed: false },
    );

    const hasFailingMonitor = otherMonitors.some((other) => {
        const statuses = latestStatuses.filter(
            (status) => status.monitorId === other.id,
        );
        const workerIds = (workersByMonitorId.get(other.id) ?? []).map(
            ({ id }) => id,
        );
        if (statuses.length === 0 || workerIds.length === 0) {
            return false;
        }

        const workerStatusById = new Map<string, WorkerStatusSnapshot>(
            statuses.map((status) => [
                status.location,
                {
                    status: normalizeMonitorStatus(status.status),
                    timestamp: status.timestamp,
                    since: status.statusSince ?? status.timestamp,
                },
            ]),
        );

        return !isAutomaticIncidentResolveEligible({
            configuredWorkerIds: getReportingWorkerIds({
                workerIds,
                workerStatusById,
                at: getLatestReportTime(statuses),
                timing: other,
            }),
            workerStatusById,
            activeIncident,
            eventTime,
            incidentRecoveryDurationSeconds: other.incidentRecoveryDuration,
        });
    });

    return hasFailingMonitor ? "ongoing" : "recovered";
}

/**
 * Processes a batch of events for a single monitor, producing monitor change records,
 * opening or resolving automatic incidents based on the monitor's pending duration,
 * and recording incident-monitor mappings and incident activities. May emit incident events and update incident rows in the database.
 *
 * @param input - Monitor event data and the transaction-scoped database client
 */
async function processMonitorEventGroup(input: {
    monitorId: string;
    monitorEvents: MonitorEvent[];
    workerId: string;
    tx: TransactionLike;
}): Promise<ProcessedMonitorEventGroup> {
    const { monitorId, monitorEvents, workerId, tx } = input;
    const result: ProcessedMonitorEventGroup = {
        organizationId: null,
        changesToInsert: [],
        incidentsToInsert: [],
        incidentUpdatesToApply: [],
        incidentMonitorsToInsert: [],
        incidentStatusPagesToInsert: [],
        activitiesToInsert: [],
        eventsToDispatch: [],
        locationStatuses: [],
    };

    const cachedMetadata = getMonitorEventMetadata(monitorId);
    let monitorConfig: MonitorEventConfig;
    let currentAssignments:
        | Pick<typeof monitor.$inferSelect, "workerIds" | "locations">
        | undefined;

    if (cachedMetadata) {
        monitorConfig = cachedMetadata.monitorConfig;
        currentAssignments = await tx.query.monitor.findFirst({
            where: eq(monitor.id, monitorId),
            columns: {
                workerIds: true,
                locations: true,
            },
        });
    } else {
        const freshMonitorConfig = await tx.query.monitor.findFirst({
            where: eq(monitor.id, monitorId),
        });

        if (!freshMonitorConfig) {
            console.warn(`Received events for unknown monitor: ${monitorId}`);
            return result;
        }

        monitorConfig = freshMonitorConfig;
        currentAssignments = freshMonitorConfig;
        setMonitorEventMetadata(monitorId, { monitorConfig });
    }

    if (!currentAssignments) {
        invalidateMonitorEventMetadataCache(monitorId);
        console.warn(`Received events for unknown monitor: ${monitorId}`);
        return result;
    }

    result.organizationId = monitorConfig.organizationId;

    const monitorWorkerIds = Array.isArray(currentAssignments.workerIds)
        ? currentAssignments.workerIds
        : [];
    const monitorLocations = Array.isArray(currentAssignments.locations)
        ? currentAssignments.locations
        : [];
    const configuredWorkers: EffectiveMonitorWorkers =
        await getEffectiveMonitorWorkers(
            {
                id: monitorId,
                workerIds: monitorWorkerIds,
                locations: monitorLocations,
            },
            { database: tx },
        );

    if (
        !configuredWorkers.some(
            (configuredWorker) => configuredWorker.id === workerId,
        )
    ) {
        console.warn(
            `Ignoring events for monitor ${monitorId} from unassigned worker ${workerId}`,
        );
        result.organizationId = null;
        return result;
    }

    const now = new Date();
    const activeMaintenance = await tx
        .select({ id: incident.id })
        .from(incident)
        .innerJoin(incidentMonitor, eq(incident.id, incidentMonitor.incidentId))
        .where(
            and(
                eq(incidentMonitor.monitorId, monitorId),
                eq(incident.severity, "maintenance"),
                isNull(incident.endedAt),
                lte(incident.startedAt, now),
                or(
                    isNull(incident.plannedEndAt),
                    gt(incident.plannedEndAt, now),
                ),
            ),
        )
        .limit(1);

    const isUnderMaintenance = activeMaintenance.length > 0;

    if (isUnderMaintenance) {
        for (const event of monitorEvents) {
            event.status = "maintenance";
        }
    }

    // Fetch active automatic incident
    const activeIncidentList = await tx
        .select({
            id: incident.id,
            status: incident.status,
            title: incident.title,
            description: incident.description,
            severity: incident.severity,
            startedAt: incident.startedAt,
            endedAt: incident.endedAt,
            type: incident.type,
        })
        .from(incident)
        .innerJoin(incidentMonitor, eq(incident.id, incidentMonitor.incidentId))
        .where(
            and(
                eq(incidentMonitor.monitorId, monitorId),
                eq(incident.type, "automatic"),
                isNull(incident.endedAt),
            ),
        )
        .limit(1);

    let activeIncident: (typeof activeIncidentList)[0] | undefined =
        activeIncidentList[0];

    const [lastRecovery] = await tx
        .select({ endedAt: incident.endedAt })
        .from(incident)
        .innerJoin(incidentMonitor, eq(incident.id, incidentMonitor.incidentId))
        .where(
            and(
                eq(incidentMonitor.monitorId, monitorId),
                eq(incident.type, "automatic"),
                // End dates are editable; a future one must not mute alerts.
                lte(incident.endedAt, now),
            ),
        )
        .orderBy(desc(incident.endedAt))
        .limit(1);
    let lastRecoveredAt = lastRecovery?.endedAt ?? null;

    // Sort by timestamp
    monitorEvents.sort(
        (a, b) =>
            new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
    );

    const configuredWorkerIds = configuredWorkers.map(
        (configuredWorker) => configuredWorker.id,
    );
    const workerLabels = new Map(
        configuredWorkers.map((workerRecord) => [
            workerRecord.id,
            `${workerRecord.name} (${workerRecord.location.toUpperCase()})`,
        ]),
    );

    const latestWorkerStatuses = await getLatestMonitorLocationStatuses(
        [monitorId],
        { database: tx },
    );
    const workerStatusById = new Map<string, WorkerStatusSnapshot>();
    for (const workerStatus of latestWorkerStatuses) {
        workerStatusById.set(workerStatus.location, {
            status: workerStatus.status as MonitorEvent["status"],
            timestamp: workerStatus.timestamp,
            since: workerStatus.statusSince ?? workerStatus.timestamp,
        });
    }

    // Evaluate at the last report time so a worker dropping out records a change.
    let currentStatus =
        latestWorkerStatuses.length > 0
            ? getAggregateMonitorStatus({
                  configuredWorkerIds: getReportingWorkerIds({
                      workerIds: configuredWorkerIds,
                      workerStatusById,
                      at: getLatestReportTime(latestWorkerStatuses),
                      timing: monitorConfig,
                  }),
                  workerStatusById,
                  incidentQuorum: monitorConfig.incidentQuorum,
                  isUnderMaintenance,
              }).status
            : undefined;

    for (const event of monitorEvents) {
        const eventTime = new Date(event.timestamp);
        const eventWorkerId = event.location || workerId;

        const previousWorkerStatus = workerStatusById.get(eventWorkerId);
        // Like the stored state, a retried older report must not replace a newer one.
        if (
            previousWorkerStatus &&
            eventTime < previousWorkerStatus.timestamp
        ) {
            continue;
        }

        const statusSince = getWorkerStatusSince({
            previous: previousWorkerStatus,
            status: event.status,
            at: eventTime,
            timing: monitorConfig,
        });

        workerStatusById.set(eventWorkerId, {
            status: event.status,
            timestamp: eventTime,
            since: statusSince,
        });
        result.locationStatuses.push({
            monitorId,
            location: eventWorkerId,
            status: event.status,
            timestamp: eventTime,
            statusSince,
        });

        const reportingWorkerIds = getReportingWorkerIds({
            workerIds: configuredWorkerIds,
            workerStatusById,
            at: eventTime,
            timing: monitorConfig,
            reportingWorkerId: eventWorkerId,
        });
        const aggregateStatus = getAggregateMonitorStatus({
            configuredWorkerIds: reportingWorkerIds,
            workerStatusById,
            incidentQuorum: monitorConfig.incidentQuorum,
            isUnderMaintenance,
            workerLabels,
        });
        const aggregateRuntimeStatus = aggregateStatus.status;
        const isChange =
            currentStatus !== undefined &&
            currentStatus !== aggregateRuntimeStatus;
        const isFirstEvent = currentStatus === undefined;

        if (isChange || isFirstEvent) {
            result.changesToInsert.push({
                id: getStableMonitorEventId(event, workerId),
                monitorId: event.monitorId,
                status: aggregateRuntimeStatus,
                timestamp: eventTime,
                location: eventWorkerId,
            });
            currentStatus = aggregateRuntimeStatus;
        }

        if (
            isAutomaticIncidentResolveEligible({
                configuredWorkerIds: reportingWorkerIds,
                workerStatusById,
                activeIncident,
                eventTime,
                incidentRecoveryDurationSeconds:
                    monitorConfig.incidentRecoveryDuration,
            })
        ) {
            const resolvedIncident = activeIncident;
            if (!resolvedIncident) {
                continue;
            }

            const sharedState = await getSharedIncidentState({
                activeIncident: resolvedIncident,
                monitorId,
                eventTime,
                tx,
            });
            if (sharedState === "ongoing") {
                continue;
            }
            if (sharedState === "closed") {
                activeIncident = undefined;
                lastRecoveredAt = eventTime;
                continue;
            }

            result.incidentUpdatesToApply.push({
                id: resolvedIncident.id,
                values: {
                    status: "resolved",
                    endedAt: eventTime,
                    resolvedAt: eventTime,
                    updatedAt: eventTime,
                },
            });

            result.eventsToDispatch.push({
                event: "incident.resolved",
                payload: {
                    incidentId: resolvedIncident.id,
                    organizationId: monitorConfig.organizationId,
                    title: `Monitor ${monitorConfig.name} recovered`,
                    description:
                        aggregateRuntimeStatus === "maintenance"
                            ? "Monitor entered maintenance."
                            : "Monitor is back up in all configured workers.",
                    severity: resolvedIncident.severity as
                        | "minor"
                        | "major"
                        | "critical"
                        | "maintenance",
                    startedAt: resolvedIncident.startedAt.toISOString(),
                    resolvedAt: eventTime.toISOString(),
                },
            });

            result.activitiesToInsert.push({
                id: crypto.randomUUID(),
                incidentId: resolvedIncident.id,
                message:
                    aggregateRuntimeStatus === "maintenance"
                        ? "Monitor entered maintenance. Incident resolved automatically."
                        : "Monitor recovered in all configured workers. Incident resolved automatically.",
                type: "event",
                createdAt: eventTime,
                userId: null,
            });

            activeIncident = undefined;
            lastRecoveredAt = eventTime;
            continue;
        }

        if (activeIncident && aggregateRuntimeStatus === "down") {
            const incidentTitle = getAutomaticIncidentTitle(
                monitorConfig.name,
                "down",
            );
            const incidentDescription = getAutomaticIncidentDescription({
                monitorName: monitorConfig.name,
                triggerStatus: "down",
                reason: aggregateStatus.statusReason,
                error: event.error,
            });

            const currentIncident: (typeof activeIncidentList)[0] =
                activeIncident;
            const isEscalation = currentIncident.severity !== "major";
            // Merged or user-edited incidents carry another title; rewriting it per monitor
            // made every event from each linked monitor look like a fresh escalation.
            const ownsIncidentText =
                currentIncident.title === incidentTitle ||
                currentIncident.title ===
                    getAutomaticIncidentTitle(monitorConfig.name, "degraded");
            const textChanged =
                ownsIncidentText &&
                (currentIncident.title !== incidentTitle ||
                    currentIncident.description !== incidentDescription);
            const failingWorkersChanged = hasFailingWorkersChanged(
                previousWorkerStatus?.status,
                event.status,
            );

            if (isEscalation || textChanged) {
                const textValues = textChanged
                    ? { title: incidentTitle, description: incidentDescription }
                    : {};

                result.incidentUpdatesToApply.push({
                    id: currentIncident.id,
                    values: {
                        ...textValues,
                        severity: "major",
                        updatedAt: eventTime,
                    },
                });

                activeIncident = {
                    ...currentIncident,
                    ...textValues,
                    severity: "major",
                };
            }

            if (isEscalation || failingWorkersChanged) {
                result.activitiesToInsert.push({
                    id: crypto.randomUUID(),
                    incidentId: currentIncident.id,
                    message: getAutomaticIncidentEscalatedMessage({
                        reason: aggregateStatus.statusReason,
                        error: event.error,
                        workerLabel:
                            workerLabels.get(eventWorkerId) || eventWorkerId,
                        isEscalation,
                    }),
                    type: "event",
                    createdAt: eventTime,
                    userId: null,
                });
            }
        }

        const openEvaluation = isAutomaticIncidentOpenEligible({
            configuredWorkerIds: reportingWorkerIds,
            workerStatusById,
            activeIncident,
            eventTime,
            incidentPendingDurationSeconds:
                monitorConfig.incidentPendingDuration,
            incidentQuorum: monitorConfig.incidentQuorum,
            lastRecoveredAt,
            isUnderMaintenance,
            workerLabels,
        });

        if (
            openEvaluation.eligible &&
            openEvaluation.triggerStatus &&
            openEvaluation.startedAt
        ) {
            const newIncidentId = crypto.randomUUID();
            const incidentTitle = getAutomaticIncidentTitle(
                monitorConfig.name,
                openEvaluation.triggerStatus,
            );
            const incidentDescription = getAutomaticIncidentDescription({
                monitorName: monitorConfig.name,
                triggerStatus: openEvaluation.triggerStatus,
                reason: openEvaluation.reason,
                error: event.error,
            });
            const incidentSeverity = getAutomaticIncidentSeverity(
                openEvaluation.triggerStatus,
            );
            activeIncident = {
                id: newIncidentId,
                status: "investigating",
                title: incidentTitle,
                description: incidentDescription,
                severity: incidentSeverity,
                startedAt: openEvaluation.startedAt,
                endedAt: null,
                type: "automatic",
            };

            result.incidentsToInsert.push({
                id: newIncidentId,
                organizationId: monitorConfig.organizationId,
                title: incidentTitle,
                description: incidentDescription,
                status: "investigating",
                severity: incidentSeverity,
                type: "automatic",
                startedAt: openEvaluation.startedAt,
                endedAt: null,
                createdAt: eventTime,
                updatedAt: eventTime,
                resolvedAt: null,
            });

            result.incidentMonitorsToInsert.push({
                incidentId: newIncidentId,
                monitorId: monitorId,
            });

            if (monitorConfig.publishIncidentToStatusPage) {
                const statusPages = await tx
                    .select({
                        statusPageId: statusPageMonitor.statusPageId,
                    })
                    .from(statusPageMonitor)
                    .innerJoin(
                        statusPage,
                        eq(statusPageMonitor.statusPageId, statusPage.id),
                    )
                    .where(
                        and(
                            eq(statusPageMonitor.monitorId, monitorId),
                            eq(
                                statusPage.organizationId,
                                monitorConfig.organizationId,
                            ),
                        ),
                    );

                for (const { statusPageId } of statusPages) {
                    result.incidentStatusPagesToInsert.push({
                        incidentId: newIncidentId,
                        statusPageId,
                    });
                }

                if (statusPages.length > 0) {
                    result.activitiesToInsert.push({
                        id: crypto.randomUUID(),
                        incidentId: newIncidentId,
                        message: `Published to ${statusPages.length} status page${statusPages.length === 1 ? "" : "s"} automatically.`,
                        type: "event",
                        createdAt: eventTime,
                        userId: null,
                    });
                }
            }

            result.activitiesToInsert.push({
                id: crypto.randomUUID(),
                incidentId: newIncidentId,
                message: getAutomaticIncidentOpenedMessage({
                    triggerStatus: openEvaluation.triggerStatus,
                    reason: openEvaluation.reason,
                }),
                type: "event",
                createdAt: eventTime,
                userId: null,
            });

            result.eventsToDispatch.push({
                event: "incident.created",
                payload: {
                    incidentId: newIncidentId,
                    organizationId: monitorConfig.organizationId,
                    title: incidentTitle,
                    description: incidentDescription,
                    severity: incidentSeverity,
                },
            });
        }
    }

    return result;
}
