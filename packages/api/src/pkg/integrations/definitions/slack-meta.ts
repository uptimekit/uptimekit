import { z } from "zod";
import type { IntegrationDefinition } from "../registry";

export const SlackConfigSchema = z.object({
    webhookUrl: z
        .string()
        .url()
        .refine((url) => url.startsWith("https://hooks.slack.com/services/"), {
            message: "Must be a valid Slack Incoming Webhook URL",
        }),
    message: z.string().optional(),
});

export const slackIntegrationMeta: Omit<
    IntegrationDefinition<z.infer<typeof SlackConfigSchema>>,
    "handler"
> = {
    id: "slack",
    name: "Slack",
    type: "export",
    logo: "/integrations/slack.png",
    description: "Get notified in your Slack channel when incidents occur.",
    configSchema: SlackConfigSchema,
    events: [
        "incident.created",
        "incident.updated",
        "incident.resolved",
        "incident.acknowledged",
        "incident.comment_added",
        "incident.merged",
        "incident.deleted",
        "monitor.ssl.expiring",
        "integration.test",
    ],
};
