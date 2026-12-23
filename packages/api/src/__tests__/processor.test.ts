import { afterEach, describe, expect, it, vi } from "vitest";
import {
    type AppEventOutboxRow,
    claimNextEvent,
    cleanupAppEventOutbox,
    ensureNotificationWorkerStarted,
    getNextRetryAt,
    MAX_EVENT_ATTEMPTS,
    markEventFailed,
    processAppEventRow,
    stopManagedNotificationWorker,
} from "../pkg/notifications/processor";

function buildRow(
    overrides: Partial<AppEventOutboxRow> = {},
): AppEventOutboxRow {
    const now = new Date("2026-06-01T10:00:00.000Z");

    return {
        id: "event-1",
        event_name: "incident.created",
        organization_id: "org-1",
        payload: {
            incidentId: "incident-1",
            organizationId: "org-1",
            title: "API down",
            severity: "major",
        },
        attempts: 1,
        last_error: null,
        created_at: now,
        available_at: now,
        ...overrides,
    };
}

describe("notification outbox processor", () => {
    afterEach(async () => {
        await stopManagedNotificationWorker();
    });

    it("does not pass Date instances into raw Postgres queries", async () => {
        const sql = vi.fn(async () => []) as any;

        await claimNextEvent({
            sql,
            workerId: "worker-1",
            staleProcessingMs: 300_000,
        });
        await markEventFailed(
            {
                id: "event-1",
                attempts: 1,
                error: new Error("failed"),
                now: new Date("2026-06-01T10:00:00.000Z"),
            },
            sql,
        );
        await cleanupAppEventOutbox({
            sql,
        });

        for (const call of sql.mock.calls) {
            for (const value of call.slice(1)) {
                expect(value).not.toBeInstanceOf(Date);
            }
        }
    });

    it("deletes outbox rows in batches until the backlog is drained", async () => {
        const counts = [5_000, 5_000, 12];
        const sql = vi.fn(async () => ({ count: counts.shift() ?? 0 })) as any;

        const deleted = await cleanupAppEventOutbox({ sql });

        expect(deleted).toBe(10_012);
        expect(sql).toHaveBeenCalledTimes(3);
    });

    it("dispatches an event row and marks it processed", async () => {
        const dispatchEvent = vi.fn(async () => undefined);
        const markProcessed = vi.fn(async () => undefined);
        const markFailed = vi.fn(async () => undefined);

        await processAppEventRow(buildRow(), {
            dispatchEvent,
            markFailed,
            markProcessed,
        });

        expect(dispatchEvent).toHaveBeenCalledWith({
            id: "event-1",
            eventName: "incident.created",
            organizationId: "org-1",
            payload: {
                incidentId: "incident-1",
                organizationId: "org-1",
                title: "API down",
                severity: "major",
            },
            attempts: 1,
            previouslyFailed: false,
            createdAt: new Date("2026-06-01T10:00:00.000Z"),
            availableAt: new Date("2026-06-01T10:00:00.000Z"),
        });
        expect(markProcessed).toHaveBeenCalledWith("event-1");
        expect(markFailed).not.toHaveBeenCalled();
    });

    it("marks the row failed when dispatch throws", async () => {
        const error = new Error("webhook failed");
        const dispatchEvent = vi.fn(async () => {
            throw error;
        });
        const markProcessed = vi.fn(async () => undefined);
        const markFailed = vi.fn(async () => undefined);

        await processAppEventRow(buildRow({ attempts: 3 }), {
            dispatchEvent,
            markFailed,
            markProcessed,
            now: new Date("2026-06-01T10:00:00.000Z"),
        });

        expect(markProcessed).not.toHaveBeenCalled();
        expect(markFailed).toHaveBeenCalledWith({
            id: "event-1",
            attempts: 3,
            error,
            now: new Date("2026-06-01T10:00:00.000Z"),
        });
    });

    it("uses exponential retry delay capped at fifteen minutes", () => {
        const now = new Date("2026-06-01T10:00:00.000Z");

        expect(getNextRetryAt(1, now).toISOString()).toBe(
            "2026-06-01T10:00:30.000Z",
        );
        expect(getNextRetryAt(3, now).toISOString()).toBe(
            "2026-06-01T10:02:00.000Z",
        );
        expect(getNextRetryAt(10, now).toISOString()).toBe(
            "2026-06-01T10:15:00.000Z",
        );
    });

    it("keeps timeseries reconciliation pending after retry exhaustion", async () => {
        const sql = vi.fn(async () => []) as any;

        await markEventFailed(
            {
                id: "timeseries-event-1",
                attempts: MAX_EVENT_ATTEMPTS,
                error: new Error("timeseries unavailable"),
                eventName: "monitor.timeseries.persist",
            },
            sql,
        );

        const queryText = sql.mock.calls[0]?.[0]?.join("") ?? "";
        expect(queryText).toContain("status = 'pending'");
        expect(queryText).not.toContain("status = 'failed'");
    });

    it("starts a single managed Postgres listener and drains on notifications", async () => {
        let notify: (() => void) | undefined;
        const unlisten = vi.fn(async () => undefined);
        const sql = vi.fn(async () => []) as any;
        sql.listen = vi.fn(async (_channel, onNotify, onListen) => {
            notify = onNotify;
            onListen();
            return { unlisten };
        });

        const firstWorker = await ensureNotificationWorkerStarted({
            workerId: "worker-1",
            sql,
        });
        const secondWorker = await ensureNotificationWorkerStarted({
            workerId: "worker-2",
            sql,
        });

        expect(secondWorker).toBe(firstWorker);
        expect(sql.listen).toHaveBeenCalledTimes(1);

        const queryCountAfterStartup = sql.mock.calls.length;
        notify?.();

        await vi.waitFor(() => {
            expect(sql.mock.calls.length).toBeGreaterThan(
                queryCountAfterStartup,
            );
        });
    });
});
