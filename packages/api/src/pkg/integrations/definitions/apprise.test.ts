import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    fetchInternalWebhook: vi.fn(
        async (_url: string, _init: RequestInit) => new Response(),
    ),
}));

vi.mock("../http", () => ({
    fetchInternalWebhook: mocks.fetchInternalWebhook,
}));

vi.mock("@uptimekit/db", () => ({
    db: {
        query: {
            incident: {
                findFirst: vi.fn(async () => null),
            },
        },
    },
}));

import { appriseIntegration } from "./apprise";
import { AppriseConfigSchema } from "./apprise-meta";

describe("apprise integration", () => {
    beforeEach(() => {
        process.env.APPRISE_URL = "http://apprise:8000/";
        mocks.fetchInternalWebhook.mockClear();
    });

    afterEach(() => {
        delete process.env.APPRISE_URL;
    });

    it("accepts non-HTTP Apprise notification URLs", () => {
        expect(
            AppriseConfigSchema.parse({
                notifyUrl: "slack://TokenA/TokenB/TokenC/#channel",
            }),
        ).toEqual({
            notifyUrl: "slack://TokenA/TokenB/TokenC/#channel",
        });
    });

    it("rejects embedded private HTTP notify URLs", async () => {
        await expect(
            appriseIntegration.handler(
                {
                    notifyUrl:
                        "slack://TokenA/TokenB/TokenC/#channel,http://127.0.0.1:5432/",
                },
                "integration.test",
                { description: "Apprise works" },
            ),
        ).rejects.toThrow(
            "apprise notify URL cannot target private IP addresses",
        );

        expect(mocks.fetchInternalWebhook).not.toHaveBeenCalled();
    });

    it("sends notifications to the configured Apprise server", async () => {
        await appriseIntegration.handler(
            { notifyUrl: "slack://TokenA/TokenB/TokenC/#channel" },
            "integration.test",
            { description: "Apprise works" },
        );

        expect(mocks.fetchInternalWebhook).toHaveBeenCalledWith(
            "http://apprise:8000/notify",
            expect.objectContaining({ method: "POST" }),
        );

        const request = mocks.fetchInternalWebhook.mock.calls[0]?.[1];
        const body = JSON.parse(String(request?.body));
        expect(body).toEqual(
            expect.objectContaining({
                urls: "slack://TokenA/TokenB/TokenC/#channel",
                title: "✅ Integration Test",
                format: "text",
            }),
        );
    });
});
