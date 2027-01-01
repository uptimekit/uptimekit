import { beforeEach, describe, expect, it, vi } from "vitest";

const queries = vi.hoisted(() => ({
    getActiveMaintenances: vi.fn(async () => []),
    getActiveStatusPageReports: vi.fn(async () => []),
    getMaintenanceHistory: vi.fn(async () => []),
    getScheduledMaintenances: vi.fn(async () => []),
    getStatusPageEvents: vi.fn(async () => ({ reports: [], maintenances: [] })),
    getStatusPageReports: vi.fn(async () => []),
}));
vi.mock("./db-queries", () => queries);

import { getStatusPageData } from "./data-preparer";
import type { StatusPageRecord } from "./db-queries";

function createPage(id: string, name: string, design: object) {
    return {
        id,
        name,
        slug: "acme",
        domain: null,
        design,
        public: true,
        password: null,
        monitors: [],
    } as StatusPageRecord;
}

describe("getStatusPageData", () => {
    beforeEach(() => vi.clearAllMocks());

    it("loads once for a saved page and its unsaved settings, without mixing them", async () => {
        const draft = await getStatusPageData(
            createPage("one", "Draft", { customCss: "body{color:red}" }),
            "acme",
        );
        const saved = await getStatusPageData(
            createPage("one", "Acme", {}),
            "acme",
        );

        expect(queries.getStatusPageEvents).toHaveBeenCalledTimes(1);
        expect(draft.config).toMatchObject({ name: "Draft" });
        expect(saved.config).toMatchObject({
            name: "Acme",
            design: { customCss: "" },
        });
    });

    it("loads again for another bar range", async () => {
        await getStatusPageData(createPage("two", "Acme", { barDays: 90 }));
        await getStatusPageData(createPage("two", "Acme", { barDays: 30 }));

        expect(queries.getStatusPageEvents.mock.calls).toEqual([
            ["two", 90],
            ["two", 30],
        ]);
    });
});
