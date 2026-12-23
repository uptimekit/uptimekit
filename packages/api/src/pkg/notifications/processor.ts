import { postgresClient } from "@uptimekit/db";
import {
    APP_EVENT_CHANNEL,
    type AppEventName,
    type AppEvents,
    type PersistedAppEvent,
} from "../../lib/events";
import { createLogger } from "../../lib/logger";
import { handleIntegrationEvent } from "../integrations/service";
import { handleSubscriberEvent } from "../subscribers/service";
import { persistMonitorTimeseriesPayload } from "../worker/timeseries-outbox";
import type { MonitorTimeseriesOutboxPayload } from "../worker/timeseries-payload";

const logger = createLogger("NOTIFICATIONS");

export const MAX_EVENT_ATTEMPTS = 5;
export const STALE_PROCESSING_MS = 5 * 60 * 1000;
export const SWEEP_INTERVAL_MS = 30_000;
const MAX_RETRY_DELAY_MS = 15 * 60 * 1000;
const BASE_RETRY_DELAY_MS = 30_000;
const LOCK_REFRESH_INTERVAL_MS = 60_000;
// Slow deliveries must not hold up alerts of other organizations.
const MAX_CONCURRENT_DRAINS = 8;
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const CLEANUP_BATCH_SIZE = 5_000;
const TIMESERIES_PERSIST_EVENT: AppEventName = "monitor.timeseries.persist";

export interface AppEventOutboxRow {
    id: string;
    event_name: AppEventName;
    organization_id: string;
    payload: unknown;
    attempts: number;
    last_error: string | null;
    created_at: Date;
    available_at: Date;
}

type NotificationSqlClient = typeof postgresClient;

interface ProcessAppEventRowDependencies {
    dispatchEvent?: (event: PersistedAppEvent) => Promise<void>;
    markProcessed?: (id: string) => Promise<void>;
    markFailed?: (input: {
        id: string;
        attempts: number;
        error: unknown;
        now?: Date;
        eventName?: AppEventName;
    }) => Promise<void>;
    now?: Date;
}

interface ManagedNotificationWorkerState {
    worker?: PostgresNotificationWorker;
    startPromise?: Promise<PostgresNotificationWorker>;
}

const managedNotificationWorkerKey = Symbol.for(
    "uptimekit.managedNotificationWorker",
);

function getManagedNotificationWorkerState() {
    const globalForWorker = globalThis as typeof globalThis &
        Record<symbol, ManagedNotificationWorkerState | undefined>;

    globalForWorker[managedNotificationWorkerKey] ??= {};
    return globalForWorker[managedNotificationWorkerKey];
}

export function getNextRetryAt(attempts: number, now = new Date()) {
    const delayMs = getRetryDelayMs(attempts);

    return new Date(now.getTime() + delayMs);
}

function getRetryDelayMs(attempts: number) {
    return Math.min(
        MAX_RETRY_DELAY_MS,
        BASE_RETRY_DELAY_MS * 2 ** Math.max(attempts - 1, 0),
    );
}

export function mapOutboxRowToEvent(row: AppEventOutboxRow): PersistedAppEvent {
    return {
        id: row.id,
        eventName: row.event_name,
        organizationId: row.organization_id,
        payload: row.payload as AppEvents[AppEventName],
        attempts: row.attempts,
        previouslyFailed: row.last_error !== null,
        createdAt: row.created_at,
        availableAt: row.available_at,
    };
}

export async function dispatchPersistedAppEvent(event: PersistedAppEvent) {
    if (event.eventName === "monitor.timeseries.persist") {
        await persistMonitorTimeseriesPayload(
            event.payload as MonitorTimeseriesOutboxPayload,
        );
        return;
    }

    const results = await Promise.allSettled([
        handleIntegrationEvent(event),
        // Subscriber delivery never fails the event, so a retry after a failed
        // integration must not email everyone again.
        event.previouslyFailed ? undefined : handleSubscriberEvent(event),
    ]);

    const failures = results.filter((result) => result.status === "rejected");
    if (failures.length === 0) {
        return;
    }

    throw new AggregateError(
        failures.map((failure) => failure.reason),
        `Failed to process event ${event.id}`,
    );
}

/**
 * Claim the next event, if any. An event waits until earlier ones of the same
 * incident are delivered or given up on, so "resolved" cannot overtake
 * "created".
 */
export async function claimNextEvent(input: {
    sql?: NotificationSqlClient;
    workerId: string;
    staleProcessingMs?: number;
}): Promise<AppEventOutboxRow | undefined> {
    const sql = input.sql ?? postgresClient;
    const staleProcessingMs = input.staleProcessingMs ?? STALE_PROCESSING_MS;

    const [row] = await sql<AppEventOutboxRow[]>`
		with next_events as (
			select candidate.id
			from app_event_outbox candidate
			where (
				(
					candidate.status = 'pending'
					and candidate.available_at <= now()
				) or (
					candidate.status = 'processing'
					and candidate.locked_at < now() - (${staleProcessingMs} * interval '1 millisecond')
				)
			)
			and not exists (
				select 1
				from app_event_outbox earlier
				where earlier.status in ('pending', 'processing')
				and earlier.payload->>'incidentId' = candidate.payload->>'incidentId'
				and (
					earlier.created_at < candidate.created_at
					-- Older versions gave events of one transaction the same time.
					or (
						earlier.created_at = candidate.created_at
						and earlier.event_name = 'incident.created'
						and candidate.event_name <> 'incident.created'
					)
				)
			)
			order by candidate.available_at asc, candidate.created_at asc
			limit 1
			for update of candidate skip locked
		)
		update app_event_outbox event
		set
			status = 'processing',
			attempts = event.attempts + 1,
			locked_at = now(),
			locked_by = ${input.workerId},
			updated_at = now()
		from next_events
		where event.id = next_events.id
		returning
			event.id,
			event.event_name,
			event.organization_id,
			event.payload,
			event.attempts,
			event.last_error,
			event.created_at,
			event.available_at
	`;

    return row;
}

/** Keep a claimed event from looking abandoned while it is being delivered. */
async function withLockRefresh<T>(
    input: { id: string; workerId: string; sql: NotificationSqlClient },
    fn: () => Promise<T>,
) {
    const { id, workerId, sql } = input;
    const timer = setInterval(() => {
        sql`
			update app_event_outbox
			set locked_at = now()
			where id = ${id}
				and status = 'processing'
				and locked_by = ${workerId}
		`.catch((error) =>
            logger.error(`Failed to refresh the lock on event ${id}`, error),
        );
    }, LOCK_REFRESH_INTERVAL_MS);
    timer.unref?.();

    try {
        return await fn();
    } finally {
        clearInterval(timer);
    }
}

export async function markEventProcessed(
    id: string,
    sql: NotificationSqlClient = postgresClient,
) {
    await sql`
		update app_event_outbox
		set
			status = 'processed',
			processed_at = now(),
			locked_at = null,
			locked_by = null,
			last_error = null,
			updated_at = now()
		where id = ${id}
	`;
}

/**
 * Time-series persistence rows carry a full copy of the check results and have
 * no audit value once written, so they are deleted instead of kept as
 * `processed`.
 */
export async function deleteAppEvent(
    id: string,
    sql: NotificationSqlClient = postgresClient,
) {
    await sql`delete from app_event_outbox where id = ${id}`;
}

function completeAppEvent(
    row: Pick<AppEventOutboxRow, "id" | "event_name">,
    sql: NotificationSqlClient = postgresClient,
) {
    return row.event_name === TIMESERIES_PERSIST_EVENT
        ? deleteAppEvent(row.id, sql)
        : markEventProcessed(row.id, sql);
}

export async function markEventFailed(
    input: {
        id: string;
        attempts: number;
        error: unknown;
        now?: Date;
        eventName?: AppEventName;
    },
    sql: NotificationSqlClient = postgresClient,
) {
    const errorMessage =
        input.error instanceof Error
            ? input.error.message
            : String(input.error);

    if (
        input.attempts >= MAX_EVENT_ATTEMPTS &&
        input.eventName !== "monitor.timeseries.persist"
    ) {
        await sql`
			update app_event_outbox
			set
				status = 'failed',
				locked_at = null,
				locked_by = null,
				last_error = ${errorMessage},
				updated_at = now()
			where id = ${input.id}
		`;
        return;
    }

    await sql`
		update app_event_outbox
		set
			status = 'pending',
			available_at = now() + (${getRetryDelayMs(input.attempts)} * interval '1 millisecond'),
			locked_at = null,
			locked_by = null,
			last_error = ${errorMessage},
			updated_at = now()
		where id = ${input.id}
	`;
}

export async function processAppEventRow(
    row: AppEventOutboxRow,
    deps: ProcessAppEventRowDependencies = {},
) {
    const event = mapOutboxRowToEvent(row);
    const dispatchEvent = deps.dispatchEvent ?? dispatchPersistedAppEvent;
    const markProcessed =
        deps.markProcessed ??
        ((id: string) => completeAppEvent({ id, event_name: row.event_name }));
    const markFailed =
        deps.markFailed ??
        ((input) =>
            markEventFailed({
                ...input,
                eventName: row.event_name,
                now: deps.now,
            }));

    try {
        await dispatchEvent(event);
        await markProcessed(row.id);
    } catch (error) {
        logger.error(`Failed to process app event ${row.id}`, error);
        await markFailed({
            id: row.id,
            attempts: row.attempts,
            error,
            now: deps.now,
        });
    }
}

async function drainPendingEvents(input: {
    workerId: string;
    sql: NotificationSqlClient;
    onClaim: () => void;
}) {
    const { workerId, sql } = input;
    let processed = 0;

    while (true) {
        const row = await claimNextEvent({ sql, workerId });
        if (!row) {
            return processed;
        }

        input.onClaim();
        await withLockRefresh({ id: row.id, workerId, sql }, () =>
            processAppEventRow(row, {
                markFailed: (failure) =>
                    markEventFailed(
                        { ...failure, eventName: row.event_name },
                        sql,
                    ),
                markProcessed: (id) =>
                    completeAppEvent({ id, event_name: row.event_name }, sql),
            }),
        );
        processed++;
    }
}

export async function cleanupAppEventOutbox(
    input: {
        processedOlderThanDays?: number;
        failedOlderThanDays?: number;
        sql?: NotificationSqlClient;
    } = {},
) {
    const sql = input.sql ?? postgresClient;
    const processedOlderThanDays = input.processedOlderThanDays ?? 7;
    const failedOlderThanDays = input.failedOlderThanDays ?? 30;
    let deleted = 0;

    // Delete in bounded batches so a large backlog never holds one long
    // transaction, and skip rows another replica is already deleting.
    while (true) {
        const result = await sql`
			delete from app_event_outbox
			where id in (
				select id
				from app_event_outbox
				where (
					status = 'processed'
					and (
						event_name = ${TIMESERIES_PERSIST_EVENT}
						or processed_at < now() - (${processedOlderThanDays} * interval '1 day')
					)
				) or (
					status = 'failed'
					and updated_at < now() - (${failedOlderThanDays} * interval '1 day')
				)
				limit ${CLEANUP_BATCH_SIZE}
				for update skip locked
			)
		`;
        const count = result?.count ?? 0;
        deleted += count;

        if (count < CLEANUP_BATCH_SIZE) {
            return deleted;
        }
    }
}

export class PostgresNotificationWorker {
    private readonly workerId: string;
    private readonly sql: NotificationSqlClient;
    private sweepInterval: ReturnType<typeof setInterval> | undefined;
    private cleanupInterval: ReturnType<typeof setInterval> | undefined;
    private unlisten: (() => Promise<void>) | undefined;
    private readonly activeDrains = new Set<Promise<void>>();
    private stopping = false;

    constructor(
        input: { workerId?: string; sql?: NotificationSqlClient } = {},
    ) {
        this.workerId =
            input.workerId ??
            `notifications-${process.pid}-${crypto.randomUUID().slice(0, 8)}`;
        this.sql = input.sql ?? postgresClient;
    }

    async start() {
        if (this.sweepInterval || this.unlisten) {
            return;
        }

        const listener = await this.sql.listen(
            APP_EVENT_CHANNEL,
            () => void this.drain(),
            () => logger.info(`Listening for ${APP_EVENT_CHANNEL}`),
        );
        this.unlisten = () => listener.unlisten();

        this.sweepInterval = setInterval(
            () => void this.drain(),
            SWEEP_INTERVAL_MS,
        );
        this.sweepInterval.unref?.();

        this.cleanupInterval = setInterval(
            () => void this.cleanup(),
            CLEANUP_INTERVAL_MS,
        );
        this.cleanupInterval.unref?.();

        void this.drain();
        void this.cleanup();
    }

    async cleanup() {
        try {
            const deleted = await cleanupAppEventOutbox({ sql: this.sql });
            if (deleted > 0) {
                logger.info(
                    `Removed ${deleted} completed app event${deleted === 1 ? "" : "s"}`,
                );
            }
        } catch (error) {
            logger.error("Failed to clean up app events", error);
        }
    }

    /**
     * Start one more delivery loop. Every claimed event starts another, so a
     * backlog spreads over all of them.
     */
    async drain() {
        if (this.stopping || this.activeDrains.size >= MAX_CONCURRENT_DRAINS) {
            return;
        }

        const drain: Promise<void> = drainPendingEvents({
            workerId: this.workerId,
            sql: this.sql,
            onClaim: () => void this.drain(),
        })
            .then((count) => {
                if (count > 0) {
                    logger.info(
                        `Processed ${count} app event${count === 1 ? "" : "s"}`,
                    );
                }
            })
            .catch((error) => {
                logger.error("Failed to drain app events", error);
            })
            .finally(() => {
                this.activeDrains.delete(drain);
            });
        this.activeDrains.add(drain);

        return drain;
    }

    async stop() {
        this.stopping = true;

        if (this.sweepInterval) {
            clearInterval(this.sweepInterval);
            this.sweepInterval = undefined;
        }

        if (this.cleanupInterval) {
            clearInterval(this.cleanupInterval);
            this.cleanupInterval = undefined;
        }

        if (this.unlisten) {
            await this.unlisten();
            this.unlisten = undefined;
        }

        await Promise.all(this.activeDrains);
    }
}

export async function startNotificationWorker() {
    const worker = new PostgresNotificationWorker();
    await worker.start();
    return worker;
}

export async function ensureNotificationWorkerStarted(
    input: { workerId?: string; sql?: NotificationSqlClient } = {},
) {
    const state = getManagedNotificationWorkerState();

    if (state.worker) {
        return state.worker;
    }

    if (state.startPromise) {
        return state.startPromise;
    }

    const worker = new PostgresNotificationWorker(input);
    state.startPromise = worker
        .start()
        .then(() => {
            state.worker = worker;
            logger.info("Postgres notification worker started");
            return worker;
        })
        .catch((error) => {
            state.startPromise = undefined;
            throw error;
        });

    return state.startPromise;
}

export async function stopManagedNotificationWorker() {
    const state = getManagedNotificationWorkerState();

    if (state.worker) {
        await state.worker.stop();
    }

    state.worker = undefined;
    state.startPromise = undefined;
}
