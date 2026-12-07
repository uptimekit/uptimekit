import http from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { assertSafeWebhookUrl } from "../../lib/safe-url";
import { fetchIntegrationWebhook } from "./http";

const dnsLookupMock = vi.hoisted(() => vi.fn());

vi.mock("node:dns/promises", () => ({
    default: {
        lookup: dnsLookupMock,
    },
}));

function listen(handler: http.RequestListener) {
    const server = http.createServer(handler);
    return new Promise<{ server: http.Server; url: string }>((resolve) => {
        server.listen(0, "127.0.0.1", () => {
            const { port } = server.address() as { port: number };
            resolve({ server, url: `http://127.0.0.1:${port}` });
        });
    });
}

describe("fetchIntegrationWebhook", () => {
    afterEach(() => {
        dnsLookupMock.mockReset();
        vi.unstubAllEnvs();
    });

    it("refuses a host that resolves to a private address when sending (DNS rebinding)", async () => {
        dnsLookupMock
            .mockResolvedValueOnce([{ address: "93.184.216.34", family: 4 }])
            .mockResolvedValueOnce([{ address: "169.254.169.254", family: 4 }]);

        await assertSafeWebhookUrl("https://hooks.example.com/hook");
        await expect(
            fetchIntegrationWebhook("https://hooks.example.com/hook", {
                method: "POST",
                body: "{}",
            }),
        ).rejects.toThrow("cannot resolve to a private IP address");
    });

    it("never follows a redirect", async () => {
        // Development skips the address checks, so local servers stand in for public and internal hosts.
        vi.stubEnv("NODE_ENV", "development");
        let internalRequests = 0;
        const internal = await listen((_request, response) => {
            internalRequests += 1;
            response.end("internal");
        });
        const redirector = await listen((_request, response) => {
            response.writeHead(302, { location: internal.url });
            response.end();
        });

        try {
            await expect(
                fetchIntegrationWebhook(redirector.url, {
                    method: "POST",
                    body: "{}",
                }),
            ).rejects.toThrow("Webhook request failed with 302");
            expect(internalRequests).toBe(0);
        } finally {
            redirector.server.close();
            internal.server.close();
        }
    });

    it("times out a response that trickles in past the deadline", async () => {
        vi.stubEnv("NODE_ENV", "development");
        const trickle = await listen((_request, response) => {
            response.writeHead(200);
            const drip = setInterval(() => response.write("."), 50);
            response.on("close", () => clearInterval(drip));
        });

        try {
            await expect(
                fetchIntegrationWebhook(
                    trickle.url,
                    { method: "POST", body: "{}" },
                    300,
                ),
            ).rejects.toThrow("Webhook request timed out after 300ms");
        } finally {
            trickle.server.closeAllConnections();
            trickle.server.close();
        }
    });
});
