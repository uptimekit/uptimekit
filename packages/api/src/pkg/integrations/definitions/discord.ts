import { db } from "@uptimekit/db";
import type { z } from "zod";
import { getResolvedIncidentDuration } from "../../../lib/duration";
import type { WorkerOfflineEventPayload } from "../../../lib/events";
import { fetchIntegrationWebhook } from "../http";
import type { IntegrationDefinition } from "../registry";
import {
    type DiscordConfigSchema,
    discordIntegrationMeta,
} from "./discord-meta";

// Discord rejects the whole message when one field value is longer.
const MAX_FIELD_LENGTH = 1024;

function codeBlock(text: string) {
    const [start, end] = ["```\n", "\n```"];
    const maxLength = MAX_FIELD_LENGTH - start.length - end.length;
    return `${start}${text.slice(0, maxLength)}${end}`;
}

/** Join as many links as fit, never cutting one in half. */
function joinLinks(links: string[]) {
    const reserved = ` and ${links.length} more`.length;
    let text = "";

    for (const [index, link] of links.entries()) {
        const next = text ? `${text}, ${link}` : link;
        if (next.length > MAX_FIELD_LENGTH - reserved) {
            return `${text} and ${links.length - index} more`.trim();
        }
        text = next;
    }

    return text;
}

export const discordIntegration: IntegrationDefinition<
    z.infer<typeof DiscordConfigSchema>
> = {
    ...discordIntegrationMeta,
    handler: async (config, event, payload: any) => {
        // Handle test event separately (no DB lookup needed)
        if (event === "integration.test") {
            const timestamp = Math.floor(Date.now() / 1000);
            const dateString = `<t:${timestamp}:D>`;
            const timeString = `<t:${timestamp}:T>`;

            const embed = {
                color: 3447003, // Blue
                description: "> `🧪` Integration test",
                fields: [
                    {
                        name: "`💻` Status",
                        value: "Your Discord integration is working correctly!",
                        inline: true,
                    },
                    {
                        name: "`📅` Date",
                        value: dateString,
                        inline: true,
                    },
                    {
                        name: "`⏰` Time",
                        value: timeString,
                        inline: true,
                    },
                    {
                        name: "`💬` Message",
                        value: codeBlock(String(payload.description)),
                    },
                ],
            };

            await fetchIntegrationWebhook(config.webhookUrl, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    content: config.message?.trim(),
                    embeds: [embed],
                }),
            });
            return;
        }

        if (event === "worker.offline") {
            const workerPayload = payload as WorkerOfflineEventPayload;
            const baseUrl =
                process.env.NEXT_PUBLIC_URL || "http://localhost:3000";

            await fetchIntegrationWebhook(config.webhookUrl, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    content: config.message?.trim(),
                    embeds: [
                        {
                            color: 16098851,
                            title: workerPayload.title.slice(0, 256),
                            description: workerPayload.description.slice(
                                0,
                                4000,
                            ),
                            url: `${baseUrl}/admin/workers`,
                            timestamp: workerPayload.detectedAt,
                        },
                    ],
                }),
            });
            return;
        }

        if (event === "monitor.ssl.expiring") {
            const sslPayload = payload as {
                monitorId: string;
                monitorName: string;
                domain: string;
                issuer?: string;
                validTo?: string;
                daysUntilExpiry: number;
                isValid: boolean;
                error?: string;
                threshold: number;
            };
            const baseUrl =
                process.env.NEXT_PUBLIC_URL || "http://localhost:3000";
            const monitorUrl = `${baseUrl}/monitors/${sslPayload.monitorId}`;
            const statusHeader = sslPayload.isValid
                ? "> SSL certificate expiring"
                : "> SSL certificate problem";
            const details =
                sslPayload.error ||
                `Certificate expires in ${sslPayload.daysUntilExpiry} day${sslPayload.daysUntilExpiry === 1 ? "" : "s"}.`;

            await fetchIntegrationWebhook(config.webhookUrl, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    embeds: [
                        {
                            color: sslPayload.isValid ? 16776960 : 16711680,
                            description: statusHeader,
                            fields: [
                                {
                                    name: "Monitor",
                                    value: sslPayload.monitorName.slice(
                                        0,
                                        MAX_FIELD_LENGTH,
                                    ),
                                    inline: true,
                                },
                                {
                                    name: "Domain",
                                    value: sslPayload.domain,
                                    inline: true,
                                },
                                {
                                    name: "Threshold",
                                    value: `${sslPayload.threshold} days`,
                                    inline: true,
                                },
                                {
                                    name: "Issuer",
                                    value: sslPayload.issuer || "Unknown",
                                    inline: true,
                                },
                                {
                                    name: "Valid until",
                                    value: sslPayload.validTo || "Unknown",
                                    inline: true,
                                },
                                {
                                    name: "Details",
                                    value: codeBlock(details),
                                },
                            ],
                        },
                    ],
                    components: [
                        {
                            type: 1,
                            components: [
                                {
                                    type: 2,
                                    style: 5,
                                    label: "View Monitor",
                                    url: monitorUrl,
                                },
                            ],
                        },
                    ],
                }),
            });
            return;
        }

        if (event === "incident.deleted") {
            const timestamp = Math.floor(Date.now() / 1000);

            await fetchIntegrationWebhook(config.webhookUrl, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    embeds: [
                        {
                            color: 9807270,
                            description: "> `🗑️` Incident deleted",
                            fields: [
                                {
                                    name: "`📋` Incident",
                                    value: payload.title.slice(0, 1024),
                                    inline: true,
                                },
                                {
                                    name: "`⚠️` Severity",
                                    value: payload.severity,
                                    inline: true,
                                },
                                {
                                    name: "`📅` Date",
                                    value: `<t:${timestamp}:D>`,
                                    inline: true,
                                },
                                {
                                    name: "`⏰` Time",
                                    value: `<t:${timestamp}:T>`,
                                    inline: true,
                                },
                                {
                                    name: "`💬` Details",
                                    value: "This incident and its history have been removed.",
                                },
                                {
                                    name: "`🆔` Incident ID",
                                    value: `\`${payload.incidentId}\``,
                                },
                            ],
                        },
                    ],
                }),
            });
            return;
        }

        // Fetch full incident data to get monitors
        const incidentData = await db.query.incident.findFirst({
            where: (t, { eq }) => eq(t.id, payload.incidentId),
            with: {
                monitors: {
                    with: {
                        monitor: true,
                    },
                },
            },
        });

        const baseUrl = process.env.NEXT_PUBLIC_URL || "http://localhost:3000";

        // Format Monitors Field
        const monitorLinks =
            joinLinks(
                (incidentData?.monitors ?? []).map((m) => {
                    const url = `${baseUrl}/monitors/${m.monitor.id}`;
                    return `[\`${m.monitor.name}\`](${url})`;
                }),
            ) || "No monitors";

        // Format Date/Time Fields
        const timestamp = Math.floor(Date.now() / 1000);
        const dateString = `<t:${timestamp}:D>`;
        const timeString = `<t:${timestamp}:T>`;
        const incidentUrl = `${baseUrl}/incidents/${payload.incidentId}`;

        const duration = getResolvedIncidentDuration(event, payload);

        const durationFields = duration
            ? [
                  {
                      name: "`⏱️` Duration",
                      value: duration,
                      inline: true,
                  },
              ]
            : [];

        // Determine Embed Content based on Event
        let statusHeader = "";
        let color = 0;
        let reasonContent = "";
        let reasonLabel = "`❓` Reason";

        switch (event) {
            case "incident.created":
                statusHeader = "> `⛔` New incident created";
                color = 16711680; // Red
                reasonContent = payload.description || "No details provided";
                break;
            case "incident.resolved":
                statusHeader = "> `✅` Incident resolved";
                color = 65280; // Green
                reasonContent =
                    payload.description || "The incident has been resolved.";
                break;
            case "incident.acknowledged":
                statusHeader = "> `👀` Incident acknowledged";
                color = 16776960; // Yellow/Orange
                reasonContent =
                    payload.description ||
                    "The incident has been acknowledged.";
                break;
            case "incident.comment_added":
                statusHeader = "> `💬` New comment";
                color = 3447003; // Blue
                reasonLabel = "`💬` Comment";
                reasonContent = payload.message || "No content";
                break;
            default:
                statusHeader = `> Event: \`${event}\``;
                color = 9807270; // Grey
                reasonContent = JSON.stringify(payload, null, 2);
        }

        const embed = {
            color: color,
            description: statusHeader,
            fields: [
                {
                    name: "`💻` Monitors",
                    value: monitorLinks,
                    inline: true,
                },
                ...durationFields,
                {
                    name: "`📅` Date",
                    value: dateString,
                    inline: true,
                },
                {
                    name: "`⏰` Time",
                    value: timeString,
                    inline: true,
                },
                {
                    name: reasonLabel,
                    value: codeBlock(reasonContent),
                },
            ],
        };

        const components = [
            {
                type: 1,
                components: [
                    {
                        type: 2,
                        style: 5, // Link Button
                        label: "Manage Incident",
                        url: incidentUrl,
                    },
                ],
            },
        ];

        await fetchIntegrationWebhook(config.webhookUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                embeds: [embed],
                components: components,
            }),
        });
    },
};
