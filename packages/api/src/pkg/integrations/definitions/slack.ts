import { db } from "@uptimekit/db";
import type { z } from "zod";
import { getResolvedIncidentDuration } from "../../../lib/duration";
import type { WorkerOfflineEventPayload } from "../../../lib/events";
import { createLogger } from "../../../lib/logger";
import { fetchIntegrationWebhook } from "../http";
import type { IntegrationDefinition } from "../registry";
import { type SlackConfigSchema, slackIntegrationMeta } from "./slack-meta";

const logger = createLogger("SLACK");

const COLORS = {
    red: "#E01E5A",
    green: "#2EB67D",
    amber: "#ECB22E",
    blue: "#36C5F0",
    gray: "#808080",
} as const;

const SEVERITY_COLORS: Record<string, string> = {
    critical: COLORS.red,
    major: COLORS.amber,
    minor: COLORS.blue,
    maintenance: COLORS.gray,
};

const EVENT_COLORS: Record<string, string> = {
    "incident.resolved": COLORS.green,
    "incident.acknowledged": COLORS.amber,
    "incident.comment_added": COLORS.blue,
    "incident.deleted": COLORS.gray,
};

interface SlackText {
    type: "plain_text" | "mrkdwn";
    text: string;
    emoji?: boolean;
}

interface SlackBlock {
    type: string;
    text?: SlackText;
    fields?: Array<{ type: "mrkdwn"; text: string }>;
    elements?: Array<Record<string, unknown>>;
    block_id?: string;
}

interface SlackPayload {
    text: string;
    attachments: Array<{
        color: string;
        blocks: SlackBlock[];
    }>;
}

interface IncidentPayload {
    incidentId: string;
    title?: string;
    description?: string | null;
    message?: string;
    severity?: string;
    status?: string;
    sourceIncidentIds?: string[];
    startedAt?: string;
    resolvedAt?: string;
}

interface IncidentRecord {
    title?: string | null;
    status?: string | null;
    monitors?: Array<{
        monitor: {
            id?: string;
            name: string;
        };
    }>;
}

interface SslPayload {
    monitorId: string;
    monitorName: string;
    domain: string;
    issuer?: string;
    validTo?: string;
    daysUntilExpiry: number;
    isValid: boolean;
    error?: string;
    threshold: number;
}

function getBaseUrl() {
    return process.env.NEXT_PUBLIC_URL || "http://localhost:3000";
}

function truncate(value: string, maxLength: number) {
    if (value.length <= maxLength) {
        return value;
    }

    return `${value.slice(0, maxLength - 1)}…`;
}

function escapeMrkdwn(value: unknown) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

function headerBlock(text: string): SlackBlock {
    return {
        type: "header",
        text: {
            type: "plain_text",
            text: truncate(text, 150),
            emoji: true,
        },
    };
}

function sectionBlock(text: string): SlackBlock {
    return {
        type: "section",
        text: {
            type: "mrkdwn",
            text: truncate(text, 3000),
        },
    };
}

function fieldsBlock(
    fields: Array<{ label: string; value: string }>,
): SlackBlock {
    return {
        type: "section",
        fields: fields.map(({ label, value }) => ({
            type: "mrkdwn",
            text: truncate(`*${label}*\n${value}`, 2000),
        })),
    };
}

function actionsBlock(label: string, url: string): SlackBlock {
    return {
        type: "actions",
        elements: [
            {
                type: "button",
                text: {
                    type: "plain_text",
                    text: label,
                    emoji: true,
                },
                url,
            },
        ],
    };
}

function contextBlock(text: string): SlackBlock {
    return {
        type: "context",
        elements: [
            {
                type: "mrkdwn",
                text: truncate(text, 3000),
            },
        ],
    };
}

function getEventColor(event: string, severity?: string) {
    const eventColor = EVENT_COLORS[event];
    if (eventColor) {
        return eventColor;
    }

    return SEVERITY_COLORS[String(severity || "").toLowerCase()] ?? COLORS.blue;
}

function getDefaultStatus(event: string) {
    switch (event) {
        case "incident.created":
            return "investigating";
        case "incident.updated":
            return "updated";
        case "incident.resolved":
            return "resolved";
        case "incident.acknowledged":
            return "acknowledged";
        case "incident.comment_added":
            return "comment added";
        case "incident.merged":
            return "merged";
        case "incident.deleted":
            return "deleted";
        default:
            return event.replace("incident.", "");
    }
}

function getIncidentCopy(
    event: string,
    payload: IncidentPayload,
    incidentData: IncidentRecord | null | undefined,
) {
    const status =
        event === "incident.resolved"
            ? "resolved"
            : incidentData?.status || payload.status || getDefaultStatus(event);

    switch (event) {
        case "incident.created":
            return {
                emoji: "⛔",
                heading: "New incident created",
                status,
                detailsLabel: "Description",
                details: payload.description || "No details provided",
            };
        case "incident.updated":
            return {
                emoji: "📝",
                heading: "Incident updated",
                status,
                detailsLabel: "Description",
                details:
                    payload.description ||
                    "The incident details have been updated.",
            };
        case "incident.resolved":
            return {
                emoji: "✅",
                heading: "Incident resolved",
                status,
                detailsLabel: "Description",
                details:
                    payload.description || "The incident has been resolved.",
            };
        case "incident.acknowledged":
            return {
                emoji: "👀",
                heading: "Incident acknowledged",
                status,
                detailsLabel: "Description",
                details:
                    payload.description ||
                    "The incident has been acknowledged.",
            };
        case "incident.comment_added":
            return {
                emoji: "💬",
                heading: "New comment",
                status,
                detailsLabel: "Comment",
                details: payload.message || "No content",
            };
        case "incident.merged":
            return {
                emoji: "🔀",
                heading: "Incident merged",
                status,
                detailsLabel: "Details",
                details:
                    payload.description ||
                    `${payload.sourceIncidentIds?.length || 0} incident(s) were merged into this one.`,
            };
        case "incident.deleted":
            return {
                emoji: "🗑️",
                heading: "Incident deleted",
                status,
                detailsLabel: "Details",
                details: "This incident and its history have been removed.",
            };
        default:
            return {
                emoji: "🔔",
                heading: `Event: ${event}`,
                status,
                detailsLabel: "Payload",
                details: JSON.stringify(payload, null, 2),
            };
    }
}

function formatMonitorLinks(incidentData: IncidentRecord | null | undefined) {
    const baseUrl = getBaseUrl();
    const monitors = incidentData?.monitors ?? [];

    if (monitors.length === 0) {
        return "No monitors";
    }

    return monitors
        .map(({ monitor }) => {
            const name = escapeMrkdwn(monitor.name);
            if (!monitor.id) {
                return name;
            }

            const url = escapeMrkdwn(`${baseUrl}/monitors/${monitor.id}`);
            return `<${url}|${name}>`;
        })
        .join(", ");
}

async function buildIncidentMessage(
    event: string,
    payload: IncidentPayload,
): Promise<SlackPayload> {
    const isDeleted = event === "incident.deleted";

    const incidentData = isDeleted
        ? null
        : await db.query.incident.findFirst({
              where: (t, { eq }) => eq(t.id, payload.incidentId),
              with: {
                  monitors: {
                      with: {
                          monitor: true,
                      },
                  },
              },
          });

    const copy = getIncidentCopy(event, payload, incidentData);
    const title = payload.title || incidentData?.title || "Incident";
    const severity = payload.severity || "unknown";
    const duration = getResolvedIncidentDuration(event, payload);
    const baseUrl = getBaseUrl();

    const fields = [
        { label: "Status", value: copy.status },
        { label: "Severity", value: severity },
        ...(isDeleted
            ? []
            : [
                  {
                      label: "Monitors",
                      value: formatMonitorLinks(incidentData),
                  },
              ]),
        ...(duration ? [{ label: "Duration", value: duration }] : []),
    ];

    const blocks: SlackBlock[] = [
        headerBlock(`${copy.emoji} ${copy.heading}`),
        sectionBlock(`*${escapeMrkdwn(title)}*`),
        fieldsBlock(fields),
        sectionBlock(`*${copy.detailsLabel}*\n${escapeMrkdwn(copy.details)}`),
    ];

    if (isDeleted) {
        blocks.push(
            contextBlock(
                `Incident ID: \`${escapeMrkdwn(payload.incidentId)}\``,
            ),
        );
    } else {
        blocks.push(
            actionsBlock(
                "Manage Incident",
                `${baseUrl}/incidents/${payload.incidentId}`,
            ),
        );
    }

    return {
        text: escapeMrkdwn(`${copy.heading}: ${title}`),
        attachments: [
            {
                color: getEventColor(event, severity),
                blocks,
            },
        ],
    };
}

function buildSslMessage(payload: SslPayload): SlackPayload {
    const title = payload.isValid
        ? "SSL certificate expiring"
        : "SSL certificate problem";
    const baseUrl = getBaseUrl();
    const monitorUrl = `${baseUrl}/monitors/${payload.monitorId}`;
    const details =
        payload.error ||
        `Certificate expires in ${payload.daysUntilExpiry} day${payload.daysUntilExpiry === 1 ? "" : "s"}.`;

    return {
        text: escapeMrkdwn(`${title}: ${payload.domain}`),
        attachments: [
            {
                color: payload.isValid ? COLORS.amber : COLORS.red,
                blocks: [
                    headerBlock(`${payload.isValid ? "🔒" : "⚠️"} ${title}`),
                    fieldsBlock([
                        {
                            label: "Monitor",
                            value: escapeMrkdwn(payload.monitorName),
                        },
                        {
                            label: "Domain",
                            value: escapeMrkdwn(payload.domain),
                        },
                        {
                            label: "Issuer",
                            value: escapeMrkdwn(payload.issuer || "Unknown"),
                        },
                        {
                            label: "Valid until",
                            value: escapeMrkdwn(payload.validTo || "Unknown"),
                        },
                        {
                            label: "Threshold",
                            value: escapeMrkdwn(`${payload.threshold} days`),
                        },
                    ]),
                    sectionBlock(`*Details*\n${escapeMrkdwn(details)}`),
                    actionsBlock("View Monitor", monitorUrl),
                ],
            },
        ],
    };
}

function buildTestMessage(payload: unknown): SlackPayload {
    const record =
        typeof payload === "object" && payload !== null
            ? (payload as Record<string, unknown>)
            : {};
    const description =
        typeof record.description === "string"
            ? record.description
            : "No details provided";

    return {
        text: "UptimeKit integration test",
        attachments: [
            {
                color: COLORS.blue,
                blocks: [
                    headerBlock("🧪 Integration Test"),
                    sectionBlock(
                        "Your Slack integration is working correctly!",
                    ),
                    sectionBlock(`*Message*\n${escapeMrkdwn(description)}`),
                ],
            },
        ],
    };
}

function withCustomMessage(
    customMessage: string | undefined,
    payload: SlackPayload,
): SlackPayload {
    const trimmed = customMessage?.trim();
    if (!trimmed) {
        return payload;
    }

    const [attachment] = payload.attachments;
    if (!attachment) {
        return payload;
    }

    return {
        ...payload,
        text: trimmed,
        attachments: [
            {
                ...attachment,
                blocks: [sectionBlock(trimmed), ...attachment.blocks],
            },
        ],
    };
}

async function sendSlackMessage(webhookUrl: string, payload: SlackPayload) {
    await fetchIntegrationWebhook(webhookUrl, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
    });
}

function buildWorkerOfflineMessage(
    payload: WorkerOfflineEventPayload,
): SlackPayload {
    const baseUrl = process.env.NEXT_PUBLIC_URL || "http://localhost:3000";
    const safeTitle = escapeMrkdwn(payload.title).slice(0, 145);
    const safeDescription = escapeMrkdwn(payload.description).slice(0, 2900);
    return {
        text: `${safeTitle}\n${safeDescription}`,
        attachments: [
            {
                color: COLORS.amber,
                blocks: [
                    {
                        type: "header",
                        text: {
                            type: "plain_text",
                            text: `⚠️ ${safeTitle}`,
                        },
                    },
                    {
                        type: "section",
                        text: {
                            type: "mrkdwn",
                            text: safeDescription,
                        },
                    },
                    {
                        type: "context",
                        elements: [
                            {
                                type: "mrkdwn",
                                text: `<${escapeMrkdwn(`${baseUrl}/admin/workers`)}|View workers>`,
                            },
                        ],
                    },
                ],
            },
        ],
    };
}

export const slackIntegration: IntegrationDefinition<
    z.infer<typeof SlackConfigSchema>
> = {
    ...slackIntegrationMeta,
    handler: async (config, event, payload) => {
        try {
            const message =
                event === "integration.test"
                    ? buildTestMessage(payload)
                    : event === "worker.offline"
                      ? buildWorkerOfflineMessage(
                            payload as WorkerOfflineEventPayload,
                        )
                      : event === "monitor.ssl.expiring"
                        ? buildSslMessage(payload as SslPayload)
                        : await buildIncidentMessage(
                              event,
                              payload as IncidentPayload,
                          );

            await sendSlackMessage(
                config.webhookUrl,
                withCustomMessage(config.message, message),
            );
        } catch (error) {
            logger.error(
                `Failed to send Slack notification for event ${event}`,
                error,
            );
            throw error;
        }
    },
};
