import { db } from "@uptimekit/db";
import { incident, incidentActivity } from "@uptimekit/db/schema/incidents";
import { and, eq, isNull } from "drizzle-orm";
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
        const externalId = alert.fingerprint;
        const externalSource = "alertmanager";

        const openIncident = await db.query.incident.findFirst({
            where: and(
                eq(incident.organizationId, organizationId),
                eq(incident.externalSource, externalSource),
                eq(incident.externalId, externalId),
                isNull(incident.endedAt),
            ),
        });

        if (alert.status === "firing") {
            if (openIncident) {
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

            await db.transaction(async (tx) => {
                await tx.insert(incident).values({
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
                });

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
            });

            result.created++;
        } else if (alert.status === "resolved" && config.autoResolve) {
            if (!openIncident) {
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
                    .where(eq(incident.id, openIncident.id));

                await tx.insert(incidentActivity).values({
                    id: crypto.randomUUID(),
                    incidentId: openIncident.id,
                    message:
                        "Incident automatically resolved by Prometheus AlertManager",
                    type: "event",
                    createdAt: now,
                });

                await publishAppEvent(
                    "incident.resolved",
                    {
                        incidentId: openIncident.id,
                        organizationId,
                        title: openIncident.title,
                        description: openIncident.description,
                        severity: openIncident.severity as
                            | "minor"
                            | "major"
                            | "critical"
                            | "maintenance",
                        startedAt: openIncident.startedAt.toISOString(),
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
