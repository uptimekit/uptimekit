import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchIntegrationWebhook } from "./http";

describe("fetchIntegrationWebhook", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("never follows redirects, even when a caller asks to", async () => {
        const fetchMock = vi.fn().mockResolvedValue(new Response("ok"));
        vi.stubGlobal("fetch", fetchMock);

        await fetchIntegrationWebhook("https://hooks.example.com", {
            method: "POST",
            redirect: "follow",
        });

        expect(fetchMock).toHaveBeenCalledWith(
            "https://hooks.example.com",
            expect.objectContaining({ redirect: "error" }),
        );
    });
});
