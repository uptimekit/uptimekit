import { expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    fetchIntegrationWebhook: vi.fn(async (_url: string, _init: RequestInit) => {
        return new Response();
    }),
}));

vi.mock("../http", () => ({
    fetchIntegrationWebhook: mocks.fetchIntegrationWebhook,
}));
vi.mock("@uptimekit/db", () => ({
    db: {
        query: {
            incident: {
                findFirst: async () => ({
                    monitors: [{ monitor: { name: "API <eu> & US" } }],
                }),
            },
        },
    },
}));

import { telegramIntegration } from "./telegram";

it("escapes error text and stays within the message limit", async () => {
    await telegramIntegration.handler(
        { botToken: "token", chatId: "1" },
        "incident.created",
        {
            incidentId: "incident-1",
            description: `invalid character '<' looking for beginning of value ${"x".repeat(9000)}`,
        },
    );

    const request = mocks.fetchIntegrationWebhook.mock.calls[0]?.[1];
    const { text } = JSON.parse(String(request?.body));
    expect(text).toContain("invalid character '&lt;' looking");
    expect(text).toContain("API &lt;eu&gt; &amp; US");
    expect(text.replace(/<[^>]+>/g, "").length).toBeLessThanOrEqual(4096);
});
