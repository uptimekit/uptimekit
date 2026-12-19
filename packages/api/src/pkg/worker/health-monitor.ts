import { db } from "@uptimekit/db";
import { user } from "@uptimekit/db/schema/auth";
import { configuration } from "@uptimekit/db/schema/configuration";
import { integrationConfig } from "@uptimekit/db/schema/integrations";
import { worker } from "@uptimekit/db/schema/workers";
import { and, eq, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import type { WorkerOfflineEventPayload } from "../../lib/events";
import { createLogger } from "../../lib/logger";
import { getWorkerOfflineNotificationThreshold } from "../../lib/worker-status";
import { integrationRegistry } from "../integrations/registry";
import { sendSubscriberEmail } from "../subscribers/email";

const logger = createLogger("WORKER_HEALTH");

const WORKER_HEALTH_CHECK_INTERVAL_MS = 60 * 1000;
const WORKER_HEALTH_STARTUP_DELAY_MS = 30 * 1000;
const EMAIL_DELIVERY_TIMEOUT_MS = 15_000;
const CONFIG_WARNING_COOLDOWN_MS = 15 * 60 * 1000;
// Arbitrary constant shared by replicas so only one runs the offline sweep.
const WORKER_HEALTH_ADVISORY_LOCK_KEY = 7_320_114_002;

export interface OfflineWorkerRecord {
    id: string;
    name: string;
    location: string;
    lastHeartbeat: Date;
}

export interface NotificationChannelRecord {
    id: string;
    name: string;
    type: string;
    config: unknown;
}

interface WorkerHealthDependencies {
    findUnnotifiedOfflineWorkers?: (
        threshold: Date,
    ) => Promise<OfflineWorkerRecord[]>;
    findAdminEmails?: () => Promise<string[]>;
    findConfiguredChannel?: () => Promise<NotificationChannelRecord | null>;
    markWorkersNotified?: (
        workers: OfflineWorkerRecord[],
        at: Date,
    ) => Promise<void>;
    sendEmail?: (input: {
        to: string;
        subject: string;
        text: string;
    }) => Promise<void>;
    sendChannelAlert?: (
        channel: NotificationChannelRecord,
        payload: WorkerOfflineEventPayload,
    ) => Promise<void>;
    withExclusiveLock?: (fn: () => Promise<void>) => Promise<boolean>;
    isEmailConfigured?: () => boolean;
    emailTimeoutMs?: number;
    now?: Date;
}

let lastMissingConfigWarningAt = 0;
let lastNoAdminsWarningAt = 0;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string) {
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => {
            reject(new Error(`${label} timed out after ${timeoutMs}ms`));
        }, timeoutMs);
    });

    return Promise.race([promise, timeoutPromise]).finally(() => {
        if (timeoutId) {
            clearTimeout(timeoutId);
        }
    });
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

async function defaultFindConfiguredChannel(): Promise<NotificationChannelRecord | null> {
    const setting = await db.query.configuration.findFirst({
        where: eq(configuration.key, "worker_offline_notification_channel_id"),
        columns: { value: true },
    });

    const channelId = setting?.value.trim();
    if (!channelId) {
        return null;
    }

    const channel = await db.query.integrationConfig.findFirst({
        where: and(
            eq(integrationConfig.id, channelId),
            eq(integrationConfig.active, true),
        ),
        columns: {
            id: true,
            name: true,
            type: true,
            config: true,
        },
    });

    return channel ?? null;
}

async function defaultSendChannelAlert(
    channel: NotificationChannelRecord,
    payload: WorkerOfflineEventPayload,
) {
    if (channel.type === "apprise" && !process.env.APPRISE_URL?.trim()) {
        throw new Error("APPRISE_URL is not configured");
    }

    const integration = integrationRegistry.get(channel.type);
    if (!integration || integration.type !== "export") {
        throw new Error(
            `Unsupported or inactive notification channel type: ${channel.type}`,
        );
    }

    await integration.handler(channel.config, "worker.offline", payload);
}

async function defaultMarkWorkersNotified(
    workers: OfflineWorkerRecord[],
    at: Date,
) {
    if (workers.length === 0) {
        return;
    }

    // Match the observed lastHeartbeat so a concurrent heartbeat recovery is
    // never overwritten by an in-flight notification sweep.
    await db
        .update(worker)
        .set({ offlineNotifiedAt: at })
        .where(
            and(
                isNull(worker.offlineNotifiedAt),
                or(
                    ...workers.map((w) =>
                        and(
                            eq(worker.id, w.id),
                            eq(worker.lastHeartbeat, w.lastHeartbeat),
                        ),
                    ),
                ),
            ),
        );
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

const MAX_LISTED_WORKERS = 15;
const MAX_ALERT_TITLE_LENGTH = 120;
const MAX_ALERT_DESCRIPTION_LENGTH = 2_400;

function truncateText(value: string, maxLength: number) {
    if (value.length <= maxLength) {
        return value;
    }

    return `${value.slice(0, maxLength - 3)}...`;
}

function buildOfflineWorkerEmail(
    offlineWorkers: OfflineWorkerRecord[],
    now: Date,
) {
    const count = offlineWorkers.length;
    const rawSubject =
        count === 1
            ? `[UptimeKit] Worker offline: ${offlineWorkers[0]?.name}`
            : `[UptimeKit] ${count} workers offline`;
    const subject = truncateText(rawSubject, MAX_ALERT_TITLE_LENGTH);

    const visibleWorkers = offlineWorkers.slice(0, MAX_LISTED_WORKERS);
    const remainingCount = count - visibleWorkers.length;
    const lines = visibleWorkers.map(
        (w) =>
            `- ${truncateText(w.name, 80)} (${w.location.toUpperCase()}) — offline for ${formatOfflineDuration(w.lastHeartbeat, now)} (last heartbeat: ${w.lastHeartbeat.toISOString()})`,
    );

    if (remainingCount > 0) {
        lines.push(
            `- ...and ${remainingCount} more offline worker${remainingCount === 1 ? "" : "s"}`,
        );
    }

    const text = truncateText(
        [
            `${count === 1 ? "A monitoring worker has" : `${count} monitoring workers have`} been offline for an extended period:`,
            "",
            ...lines,
            "",
            "Monitors that rely solely on offline workers will no longer report as operational until a worker resumes reporting.",
        ].join("\n"),
        MAX_ALERT_DESCRIPTION_LENGTH,
    );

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
    const findConfiguredChannel =
        dependencies.findConfiguredChannel ?? defaultFindConfiguredChannel;
    const markWorkersNotified =
        dependencies.markWorkersNotified ?? defaultMarkWorkersNotified;
    const sendEmail = dependencies.sendEmail ?? sendSubscriberEmail;
    const sendChannelAlert =
        dependencies.sendChannelAlert ?? defaultSendChannelAlert;
    const withExclusiveLock =
        dependencies.withExclusiveLock ?? withWorkerHealthLock;
    const isEmailConfigured =
        dependencies.isEmailConfigured ?? isEmailProviderConfigured;
    const emailTimeoutMs =
        dependencies.emailTimeoutMs ?? EMAIL_DELIVERY_TIMEOUT_MS;

    let notifiedWorkers: OfflineWorkerRecord[] = [];

    const ran = await withExclusiveLock(async () => {
        const offlineWorkers = await findUnnotifiedOfflineWorkers(threshold);
        if (offlineWorkers.length === 0) {
            return;
        }

        const [emailEnabled, configuredChannel] = await Promise.all([
            Promise.resolve(isEmailConfigured()),
            findConfiguredChannel(),
        ]);
        const adminEmails = emailEnabled ? await findAdminEmails() : [];

        if (adminEmails.length === 0 && !configuredChannel) {
            if (!emailEnabled) {
                if (
                    now.getTime() - lastMissingConfigWarningAt >=
                    CONFIG_WARNING_COOLDOWN_MS
                ) {
                    lastMissingConfigWarningAt = now.getTime();
                    logger.warn(
                        `${offlineWorkers.length} worker(s) offline for >15m, but neither EMAIL_PROVIDER nor a notification channel is configured; skipping notification`,
                    );
                }
            } else if (
                now.getTime() - lastNoAdminsWarningAt >=
                CONFIG_WARNING_COOLDOWN_MS
            ) {
                lastNoAdminsWarningAt = now.getTime();
                logger.warn(
                    `${offlineWorkers.length} worker(s) offline for >15m, but no admin email addresses or notification channel were found`,
                );
            }
            return;
        }

        const { subject, text } = buildOfflineWorkerEmail(offlineWorkers, now);
        const deliveries: Array<Promise<void>> = adminEmails.map((email) =>
            withTimeout(
                sendEmail({ to: email, subject, text }),
                emailTimeoutMs,
                `Offline worker email to ${email}`,
            ).catch((error) => {
                logger.error(
                    `Failed to send offline worker alert to ${email}`,
                    error,
                );
                throw error;
            }),
        );

        if (configuredChannel) {
            const channelPayload: WorkerOfflineEventPayload = {
                title: subject,
                description: text,
                workers: offlineWorkers.map((w) => ({
                    id: w.id,
                    name: w.name,
                    location: w.location,
                    lastHeartbeat: w.lastHeartbeat.toISOString(),
                })),
                detectedAt: now.toISOString(),
            };

            deliveries.push(
                withTimeout(
                    sendChannelAlert(configuredChannel, channelPayload),
                    emailTimeoutMs,
                    `Offline worker channel alert (${configuredChannel.name})`,
                ).catch((error) => {
                    logger.error(
                        `Failed to send offline worker alert to channel ${configuredChannel.name}`,
                        error,
                    );
                    throw error;
                }),
            );
        }

        const results = await Promise.allSettled(deliveries);
        const deliveredCount = results.filter(
            (result) => result.status === "fulfilled",
        ).length;

        if (deliveredCount > 0) {
            await markWorkersNotified(offlineWorkers, now);
            notifiedWorkers = offlineWorkers;
            logger.info(
                `Sent offline worker alert for ${offlineWorkers.length} worker(s) via ${deliveredCount} delivery target(s)`,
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
