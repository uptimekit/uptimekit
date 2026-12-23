import { describe, expect, it, vi } from "vitest";

const access = vi.hoisted(() => ({ isPublic: true }));

vi.mock("./access-check", () => ({
    canAccessStatusPage: async () => true,
    isStatusPagePubliclyAccessible: () => access.isPublic,
}));
vi.mock("./subpage-data-preparer", () => ({
    prepareUpdatesPageData: async () => ({
        config: { name: "Acme" },
        activeIssues: [],
        allUpdates: [],
    }),
}));

import type { StatusPageRecord } from "./db-queries";
import { renderStatusFeed } from "./status-feed";

describe("renderStatusFeed caching", () => {
    it.each([
        [true, /^public/],
        [false, /^private, no-store$/],
    ])("public page %s", async (isPublic, cacheControl) => {
        access.isPublic = isPublic;

        const response = await renderStatusFeed({
            request: new Request("https://status.example.com/rss.xml"),
            pageConfig: {} as StatusPageRecord,
            format: "rss",
        });

        expect(response.headers.get("cache-control")).toMatch(cacheControl);
    });
});
