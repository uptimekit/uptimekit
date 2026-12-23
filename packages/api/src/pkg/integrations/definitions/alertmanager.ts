import { db } from "@uptimekit/db";
import { incident, incidentActivity } from "@uptimekit/db/schema/incidents";
import { and, eq, or, sql } from "drizzle-orm";
import type { z } from "zod";
import { publishAppEvent } from "../../../lib/events";
import type { IntegrationDefinition } from "../registry";
import {
    type AlertManagerConfig,
    type AlertManagerConfigSchema,
    type AlertManagerPayload,
    alertManagerIntegrationMeta,
} from "./alertmanager-meta";

export interface AlertManagerWebhookResult {
    created: number;
    resolved: number;
    skipped: number;
}

function mapSeverity(
    alertSeverity: string | undefined,
    defaultSeverity: "minor" | "major" | "critical",
): "minor" | "major" | "critical" {
    switch (alertSeverity?.toLowerCase()) {
        case "critical":
            return "critical";
        case "warning":
            return "major";
        case "info":
            return "minor";
        default:
            return defaultSeverity;
    }
}

function interpolateTemplate(
    template: string,
    labels: Record<string, string>,
): string {
    return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
        const value = labels[key];
        return value !== undefined ? value : match;
    });
}

type AlertManagerAlert = AlertManagerPayload["alerts"][number];
type AlertIncident = Pick<
    typeof incident.$inferSelect,
    "externalId" | "startedAt" | "endedAt"
>;

/**
 * An alert keeps its fingerprint every time it fires, so the start time tells
 * one firing from the next. Older incidents only stored the fingerprint.
 */
function getFiringId(alert: AlertManagerAlert) {
    return `${alert.fingerprint}:${alert.startsAt}`;
}

function getFiringStartMs(item: AlertIncident, alert: AlertManagerAlert) {
    const startsAt = item.externalId?.slice(alert.fingerprint.length + 1);
    return startsAt ? Date.parse(startsAt) : item.startedAt.getTime();
}

/** Repeats of a firing arrive for as long as it lasts, even once resolved here. */
export function isKnownFiring(
    items: AlertIncident[],
    alert: AlertManagerAlert,
) {
    return items.some(
        (item) =>
            !item.endedAt ||
            item.externalId === getFiringId(alert) ||
            (item.externalId === alert.fingerprint &&
                Date.parse(alert.startsAt) <= item.endedAt.getTime()),
    );
}

/** A late "resolved" of an earlier firing must not close the current one. */
export function findIncidentToResolve<T extends AlertIncident>(
    items: T[],
    alert: AlertManagerAlert,
) {
    return items.find(
        (item) =>
            !item.endedAt &&
            !(Date.parse(alert.endsAt) < getFiringStartMs(item, alert)),
    );
}

export async function processAlertManagerWebhook(
    config: AlertManagerConfig,
    organizationId: string,
    payload: AlertManagerPayload,
): Promise<AlertManagerWebhookResult> {
    const result: AlertManagerWebhookResult = {
        created: 0,
        resolved: 0,
        skipped: 0,
    };

    for (const alert of payload.alerts) {
        const externalId = getFiringId(alert);
        const externalSource = "alertmanager";

        const alertIncidents = await db.query.incident.findMany({
            where: and(
                eq(incident.organizationId, organizationId),
                eq(incident.externalSource, externalSource),
                or(
                    eq(incident.externalId, alert.fingerprint),
                    sql`starts_with(${incident.externalId}, ${`${alert.fingerprint}:`})`,
                ),
            ),
        });

        if (alert.status === "firing") {
            if (isKnownFiring(alertIncidents, alert)) {
                result.skipped++;
                continue;
            }

            const title = interpolateTemplate(
                config.titleTemplate,
                alert.labels,
            );
            const severity = mapSeverity(
                alert.labels.severity,
                config.defaultSeverity,
            );
            const description =
                alert.annotations.description ||
                alert.annotations.summary ||
                `Alert from Prometheus AlertManager: ${alert.labels.alertname}`;

            const incidentId = crypto.randomUUID();
            const now = new Date();

            const isCreated = await db.transaction(async (tx) => {
                const inserted = await tx
                    .insert(incident)
                    .values({
                        id: incidentId,
                        organizationId,
                        title,
                        description,
                        severity,
                        status: "investigating",
                        type: "automatic",
                        externalId,
                        externalSource,
                        startedAt: now,
                        endedAt: null,
                        createdAt: now,
                        updatedAt: now,
                        resolvedAt: null,
                    })
                    // The same notification can arrive twice at once.
                    .onConflictDoNothing()
                    .returning({ id: incident.id });
                if (inserted.length === 0) {
                    return false;
                }

                await tx.insert(incidentActivity).values({
                    id: crypto.randomUUID(),
                    incidentId,
                    message: `Incident created automatically from Prometheus AlertManager alert: ${alert.labels.alertname}`,
                    type: "event",
                    createdAt: now,
                });

                await publishAppEvent(
                    "incident.created",
                    {
                        incidentId,
                        organizationId,
                        title,
                        description,
                        severity,
                    },
                    { tx },
                );

                return true;
            });

            if (isCreated) {
                result.created++;
            } else {
                result.skipped++;
            }
        } else if (alert.status === "resolved" && config.autoResolve) {
            const existingIncident = findIncidentToResolve(
                alertIncidents,
                alert,
            );
            if (!existingIncident) {
                result.skipped++;
                continue;
            }

            const now = new Date();

            await db.transaction(async (tx) => {
                await tx
                    .update(incident)
                    .set({
                        status: "resolved",
                        endedAt: now,
                        resolvedAt: now,
                        updatedAt: now,
                    })
                    .where(eq(incident.id, existingIncident.id));

                await tx.insert(incidentActivity).values({
                    id: crypto.randomUUID(),
                    incidentId: existingIncident.id,
                    message:
                        "Incident automatically resolved by Prometheus AlertManager",
                    type: "event",
                    createdAt: now,
                });

                await publishAppEvent(
                    "incident.resolved",
                    {
                        incidentId: existingIncident.id,
                        organizationId,
                        title: existingIncident.title,
                        description: existingIncident.description,
                        severity: existingIncident.severity as
                            | "minor"
                            | "major"
                            | "critical"
                            | "maintenance",
                        startedAt: existingIncident.startedAt.toISOString(),
                        resolvedAt: now.toISOString(),
                    },
                    { tx },
                );
            });

            result.resolved++;
        } else {
            result.skipped++;
        }
    }

    return result;
}

export const alertManagerIntegration: IntegrationDefinition<
    z.infer<typeof AlertManagerConfigSchema>
> = {
    ...alertManagerIntegrationMeta,
    handler: async () => {
        // Import integrations don't use the event-based handler
        // They process incoming webhooks directly via processAlertManagerWebhook
    },
};
