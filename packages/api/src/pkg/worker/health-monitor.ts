import { db } from "@uptimekit/db";
import { user } from "@uptimekit/db/schema/auth";
import { worker } from "@uptimekit/db/schema/workers";
import { and, eq, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { createLogger } from "../../lib/logger";
import { getWorkerOfflineNotificationThreshold } from "../../lib/worker-status";
import { sendSubscriberEmail } from "../subscribers/email";

const logger = createLogger("WORKER_HEALTH");

const WORKER_HEALTH_CHECK_INTERVAL_MS = 60 * 1000;
const WORKER_HEALTH_STARTUP_DELAY_MS = 30 * 1000;
// Arbitrary constant shared by replicas so only one runs the offline sweep.
const WORKER_HEALTH_ADVISORY_LOCK_KEY = 7_320_114_002;

export interface OfflineWorkerRecord {
    id: string;
    name: string;
    location: string;
    lastHeartbeat: Date;
}

interface WorkerHealthDependencies {
    findUnnotifiedOfflineWorkers?: (
        threshold: Date,
    ) => Promise<OfflineWorkerRecord[]>;
    findAdminEmails?: () => Promise<string[]>;
    markWorkersNotified?: (workerIds: string[], at: Date) => Promise<void>;
    sendEmail?: (input: {
        to: string;
        subject: string;
        text: string;
    }) => Promise<void>;
    withExclusiveLock?: (fn: () => Promise<void>) => Promise<boolean>;
    isEmailConfigured?: () => boolean;
    now?: Date;
}

function isEmailProviderConfigured() {
    const provider = (process.env.EMAIL_PROVIDER || "").trim().toLowerCase();
    return provider === "resend" || provider === "smtp";
}

async function defaultFindUnnotifiedOfflineWorkers(
    threshold: Date,
): Promise<OfflineWorkerRecord[]> {
    const rows = await db
        .select({
            id: worker.id,
            name: worker.name,
            location: worker.location,
            lastHeartbeat: worker.lastHeartbeat,
        })
        .from(worker)
        .where(
            and(
                eq(worker.active, true),
                isNotNull(worker.lastHeartbeat),
                lt(worker.lastHeartbeat, threshold),
                isNull(worker.offlineNotifiedAt),
            ),
        );

    return rows.filter(
        (row): row is OfflineWorkerRecord => row.lastHeartbeat !== null,
    );
}

async function defaultFindAdminEmails(): Promise<string[]> {
    const admins = await db
        .select({ email: user.email })
        .from(user)
        .where(eq(user.role, "admin"));

    return admins.map((admin) => admin.email).filter(Boolean);
}

async function defaultMarkWorkersNotified(workerIds: string[], at: Date) {
    if (workerIds.length === 0) {
        return;
    }

    await db
        .update(worker)
        .set({ offlineNotifiedAt: at })
        .where(inArray(worker.id, workerIds));
}

async function withWorkerHealthLock(fn: () => Promise<void>) {
    return db.transaction(async (tx) => {
        const [lock] = await tx.execute<{ acquired: boolean }>(
            sql`select pg_try_advisory_xact_lock(${WORKER_HEALTH_ADVISORY_LOCK_KEY}) as acquired`,
        );
        if (!lock?.acquired) {
            return false;
        }

        await fn();
        return true;
    });
}

function formatOfflineDuration(lastHeartbeat: Date, now: Date) {
    const minutes = Math.max(
        1,
        Math.round((now.getTime() - lastHeartbeat.getTime()) / 60_000),
    );
    if (minutes < 60) {
        return `${minutes} minute${minutes === 1 ? "" : "s"}`;
    }
    const hours = Math.floor(minutes / 60);
    const remainingMinutes = minutes % 60;
    return remainingMinutes > 0
        ? `${hours}h ${remainingMinutes}m`
        : `${hours} hour${hours === 1 ? "" : "s"}`;
}

function buildOfflineWorkerEmail(
    offlineWorkers: OfflineWorkerRecord[],
    now: Date,
) {
    const count = offlineWorkers.length;
    const subject =
        count === 1
            ? `[UptimeKit] Worker offline: ${offlineWorkers[0]?.name}`
            : `[UptimeKit] ${count} workers offline`;

    const lines = offlineWorkers.map(
        (w) =>
            `- ${w.name} (${w.location.toUpperCase()}) — offline for ${formatOfflineDuration(w.lastHeartbeat, now)} (last heartbeat: ${w.lastHeartbeat.toISOString()})`,
    );

    const text = [
        `${count === 1 ? "A monitoring worker has" : `${count} monitoring workers have`} been offline for an extended period:`,
        "",
        ...lines,
        "",
        "Monitors that rely solely on offline workers will no longer report as operational until a worker resumes reporting.",
    ].join("\n");

    return { subject, text };
}

/**
 * Notify instance administrators when active workers have been offline past the
 * extended threshold.
 */
export async function checkOfflineWorkers(
    dependencies: WorkerHealthDependencies = {},
): Promise<OfflineWorkerRecord[]> {
    const now = dependencies.now ?? new Date();
    const threshold = getWorkerOfflineNotificationThreshold(now);
    const findUnnotifiedOfflineWorkers =
        dependencies.findUnnotifiedOfflineWorkers ??
        defaultFindUnnotifiedOfflineWorkers;
    const findAdminEmails =
        dependencies.findAdminEmails ?? defaultFindAdminEmails;
    const markWorkersNotified =
        dependencies.markWorkersNotified ?? defaultMarkWorkersNotified;
    const sendEmail = dependencies.sendEmail ?? sendSubscriberEmail;
    const withExclusiveLock =
        dependencies.withExclusiveLock ?? withWorkerHealthLock;
    const isEmailConfigured =
        dependencies.isEmailConfigured ?? isEmailProviderConfigured;

    let notifiedWorkers: OfflineWorkerRecord[] = [];

    const ran = await withExclusiveLock(async () => {
        const offlineWorkers = await findUnnotifiedOfflineWorkers(threshold);
        if (offlineWorkers.length === 0) {
            return;
        }

        if (!isEmailConfigured()) {
            logger.warn(
                `${offlineWorkers.length} worker(s) offline for >15m, but EMAIL_PROVIDER is not configured; skipping email notification`,
            );
            await markWorkersNotified(
                offlineWorkers.map((w) => w.id),
                now,
            );
            notifiedWorkers = offlineWorkers;
            return;
        }

        const adminEmails = await findAdminEmails();
        if (adminEmails.length === 0) {
            logger.warn(
                `${offlineWorkers.length} worker(s) offline for >15m, but no admin email addresses were found`,
            );
            await markWorkersNotified(
                offlineWorkers.map((w) => w.id),
                now,
            );
            notifiedWorkers = offlineWorkers;
            return;
        }

        const { subject, text } = buildOfflineWorkerEmail(offlineWorkers, now);
        let deliveredCount = 0;

        for (const email of adminEmails) {
            try {
                await sendEmail({ to: email, subject, text });
                deliveredCount++;
            } catch (error) {
                logger.error(
                    `Failed to send offline worker alert to ${email}`,
                    error,
                );
            }
        }

        if (deliveredCount > 0) {
            await markWorkersNotified(
                offlineWorkers.map((w) => w.id),
                now,
            );
            notifiedWorkers = offlineWorkers;
            logger.info(
                `Sent offline worker alert for ${offlineWorkers.length} worker(s) to ${deliveredCount} admin(s)`,
            );
        }
    });

    return ran ? notifiedWorkers : [];
}

interface WorkerHealthSchedulerState {
    timer?: ReturnType<typeof setTimeout>;
}

const workerHealthSchedulerKey = Symbol.for("uptimekit.workerHealthScheduler");

function getWorkerHealthSchedulerState(): WorkerHealthSchedulerState {
    const globalForScheduler = globalThis as unknown as {
        [workerHealthSchedulerKey]?: WorkerHealthSchedulerState;
    };

    globalForScheduler[workerHealthSchedulerKey] ??= {};
    return globalForScheduler[workerHealthSchedulerKey];
}

function scheduleNextRun(state: WorkerHealthSchedulerState, delayMs: number) {
    state.timer = setTimeout(() => {
        checkOfflineWorkers()
            .catch((error) => {
                logger.error("Failed to check offline workers", error);
            })
            .finally(() => {
                if (state.timer) {
                    scheduleNextRun(state, WORKER_HEALTH_CHECK_INTERVAL_MS);
                }
            });
    }, delayMs);
    state.timer.unref?.();
}

export function startWorkerHealthMonitor() {
    const state = getWorkerHealthSchedulerState();
    if (state.timer) {
        return;
    }

    scheduleNextRun(state, WORKER_HEALTH_STARTUP_DELAY_MS);
}

export function stopWorkerHealthMonitor() {
    const state = getWorkerHealthSchedulerState();
    if (state.timer) {
        clearTimeout(state.timer);
    }
    state.timer = undefined;
}
