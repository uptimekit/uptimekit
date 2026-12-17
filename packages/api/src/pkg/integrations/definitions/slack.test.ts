import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    fetchIntegrationWebhook: vi.fn(
        async (_url: string, _init: RequestInit) => new Response(),
    ),
    findIncident: vi.fn(),
}));

vi.mock("../http", () => ({
    fetchIntegrationWebhook: mocks.fetchIntegrationWebhook,
}));

vi.mock("@uptimekit/db", () => ({
    db: {
        query: {
            incident: {
                findFirst: mocks.findIncident,
            },
        },
    },
}));

import { discordIntegrationMeta } from "./discord-meta";
import { slackIntegration } from "./slack";
import { SlackConfigSchema, slackIntegrationMeta } from "./slack-meta";

const slackWebhookPrefix = "https://hooks.slack.com/services";
const baseConfig = {
    webhookUrl: `${slackWebhookPrefix}/T00000000/B00000000/test-token`,
};

function getRequestBody() {
    const request = mocks.fetchIntegrationWebhook.mock.calls[0]?.[1];
    return JSON.parse(String(request?.body));
}

describe("slack integration", () => {
    beforeEach(() => {
        mocks.fetchIntegrationWebhook.mockClear();
        mocks.findIncident.mockReset();
        mocks.findIncident.mockResolvedValue({
            title: "API unavailable",
            status: "investigating",
            monitors: [
                { monitor: { id: "monitor-1", name: "API" } },
                { monitor: { id: "monitor-2", name: "Website" } },
            ],
        });
    });

    it("validates Slack incoming webhook URLs", () => {
        expect(SlackConfigSchema.safeParse(baseConfig).success).toBe(true);
        expect(
            SlackConfigSchema.safeParse({
                webhookUrl:
                    "https://hooks.slack.com.evil.example/services/T/B/XXX",
            }).success,
        ).toBe(false);
        expect(
            SlackConfigSchema.safeParse({
                webhookUrl: "https://example.com/webhook",
            }).success,
        ).toBe(false);
    });

    it("supports the same events as Discord", () => {
        expect(slackIntegrationMeta.events).toEqual(
            discordIntegrationMeta.events,
        );
        expect(slackIntegration.events).toEqual(discordIntegrationMeta.events);
    });

    it("sends integration test messages without querying incidents", async () => {
        await slackIntegration.handler(baseConfig, "integration.test", {
            description: "Slack works",
        });

        expect(mocks.findIncident).not.toHaveBeenCalled();
        expect(mocks.fetchIntegrationWebhook).toHaveBeenCalledWith(
            baseConfig.webhookUrl,
            expect.objectContaining({
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
            }),
        );

        const body = getRequestBody();
        expect(body.text).toBe("UptimeKit integration test");
        expect(JSON.stringify(body)).toContain("Slack works");
        expect(JSON.stringify(body)).toContain(
            "Your Slack integration is working correctly!",
        );
    });

    it("formats created incidents with status, severity, monitors, link and severity colour", async () => {
        await slackIntegration.handler(baseConfig, "incident.created", {
            incidentId: "incident-1",
            organizationId: "org-1",
            title: "API unavailable",
            description: "Health check failed",
            severity: "critical",
        });

        expect(mocks.findIncident).toHaveBeenCalledOnce();
        const body = getRequestBody();
        expect(body.text).toBe("New incident created: API unavailable");
        expect(body.attachments[0].color).toBe("#E01E5A");

        const serialized = JSON.stringify(body);
        expect(serialized).toContain("API unavailable");
        expect(serialized).toContain("investigating");
        expect(serialized).toContain("critical");
        expect(serialized).toContain(
            "<http://localhost:3000/monitors/monitor-1|API>",
        );
        expect(serialized).toContain(
            "<http://localhost:3000/monitors/monitor-2|Website>",
        );
        expect(serialized).toContain("Health check failed");
        expect(body.attachments[0].blocks).toContainEqual(
            expect.objectContaining({
                type: "actions",
                elements: [
                    expect.objectContaining({
                        type: "button",
                        text: expect.objectContaining({
                            text: "Manage Incident",
                        }),
                        url: "http://localhost:3000/incidents/incident-1",
                    }),
                ],
            }),
        );
    });

    it("uses the resolved timeline snapshot and status for resolution events", async () => {
        mocks.findIncident.mockResolvedValueOnce({
            title: "API unavailable",
            status: "investigating",
            monitors: [{ monitor: { id: "monitor-1", name: "API" } }],
        });

        await slackIntegration.handler(baseConfig, "incident.resolved", {
            incidentId: "incident-1",
            organizationId: "org-1",
            title: "API unavailable",
            severity: "critical",
            startedAt: "2026-01-01T10:00:00.000Z",
            resolvedAt: "2026-01-01T12:15:00.000Z",
        });

        const body = getRequestBody();
        expect(body.attachments[0].color).toBe("#2EB67D");
        const serialized = JSON.stringify(body);
        expect(serialized).toContain("2h 15m");
        expect(serialized).toContain("*Status*\\nresolved");
        expect(serialized).not.toContain("*Status*\\ninvestigating");
    });

    it("keeps Slack field text within the 2000 character limit for long monitor lists", async () => {
        mocks.findIncident.mockResolvedValueOnce({
            title: "Wide outage",
            status: "investigating",
            monitors: Array.from({ length: 100 }, (_, index) => ({
                monitor: {
                    id: `monitor-${index}`,
                    name: `Monitor with a fairly long name ${index}`,
                },
            })),
        });

        await slackIntegration.handler(baseConfig, "incident.created", {
            incidentId: "incident-1",
            organizationId: "org-1",
            title: "Wide outage",
            severity: "critical",
        });

        const body = getRequestBody();
        const fieldBlocks = body.attachments[0].blocks.filter(
            (block: { fields?: unknown[] }) => Array.isArray(block.fields),
        );
        expect(fieldBlocks).not.toHaveLength(0);
        for (const block of fieldBlocks) {
            for (const field of block.fields) {
                expect(field.text.length).toBeLessThanOrEqual(2000);
            }
        }
        expect(JSON.stringify(body)).toContain(
            "Monitor with a fairly long name 0",
        );
    });

    it("escapes user-controlled text in Slack mrkdwn fields and fallbacks", async () => {
        await slackIntegration.handler(baseConfig, "incident.created", {
            incidentId: "incident-1",
            organizationId: "org-1",
            title: "<!channel> API unavailable",
            description: "<https://phish.example|Click here>",
            severity: "critical",
        });

        const body = getRequestBody();
        const serialized = JSON.stringify(body);
        expect(body.text).toBe(
            "New incident created: &lt;!channel&gt; API unavailable",
        );
        expect(serialized).toContain("&lt;!channel&gt;");
        expect(serialized).toContain(
            "&lt;https://phish.example|Click here&gt;",
        );
        expect(serialized).not.toContain("<!channel>");
    });

    it("formats deleted incidents without querying or linking to the removed incident", async () => {
        await slackIntegration.handler(baseConfig, "incident.deleted", {
            incidentId: "incident-1",
            organizationId: "org-1",
            title: "API unavailable",
            severity: "critical",
        });

        expect(mocks.findIncident).not.toHaveBeenCalled();

        const body = getRequestBody();
        const serialized = JSON.stringify(body);
        expect(body.attachments[0].color).toBe("#808080");
        expect(serialized).toContain("API unavailable");
        expect(serialized).toContain("critical");
        expect(serialized).toContain(
            "This incident and its history have been removed.",
        );
        expect(serialized).not.toContain("Manage Incident");
        expect(serialized).not.toContain("/incidents/incident-1");
        expect(serialized).not.toContain("Monitors");
        expect(serialized).not.toContain("organizationId");
    });

    it("bounds long deleted incident titles to Slack's section text limit", async () => {
        await slackIntegration.handler(baseConfig, "incident.deleted", {
            incidentId: "incident-1",
            organizationId: "org-1",
            title: "A".repeat(5000),
            severity: "critical",
        });

        const body = getRequestBody();
        for (const block of body.attachments[0].blocks) {
            if (block.text) {
                expect(block.text.text.length).toBeLessThanOrEqual(3000);
            }
        }
    });

    it("formats SSL expiry notifications with a monitor link and escapes certificate fields", async () => {
        await slackIntegration.handler(baseConfig, "monitor.ssl.expiring", {
            monitorId: "monitor-1",
            monitorName: "<!channel> API",
            domain: "api.example.com",
            issuer: "<https://phish.example|Let's Encrypt>",
            validTo: "2026-12-31",
            daysUntilExpiry: 5,
            isValid: true,
            threshold: 14,
        });

        expect(mocks.findIncident).not.toHaveBeenCalled();
        const body = getRequestBody();
        expect(body.text).toBe("SSL certificate expiring: api.example.com");
        expect(body.attachments[0].color).toBe("#ECB22E");
        const serialized = JSON.stringify(body);
        expect(serialized).toContain("api.example.com");
        expect(serialized).toContain("&lt;!channel&gt; API");
        expect(serialized).toContain(
            "&lt;https://phish.example|Let's Encrypt&gt;",
        );
        expect(serialized).not.toContain("<!channel>");
        expect(serialized).toContain("Certificate expires in 5 days.");
        expect(serialized).toContain(
            "http://localhost:3000/monitors/monitor-1",
        );
    });

    it("includes optional custom messages", async () => {
        await slackIntegration.handler(
            {
                ...baseConfig,
                message: "  <!channel> incident alert  ",
            },
            "incident.created",
            {
                incidentId: "incident-1",
                organizationId: "org-1",
                title: "API unavailable",
                severity: "minor",
            },
        );

        const body = getRequestBody();
        expect(body.text).toBe("<!channel> incident alert");
        expect(JSON.stringify(body)).toContain("<!channel> incident alert");
    });
});
