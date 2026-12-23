import { describe, expect, it } from "vitest";
import { normalizeStatusPageDesign } from "@/status-page/lib/status-page-config";
import { buildSampleData } from "./sample-data";

describe("buildSampleData", () => {
    it("shows the outage on both days when it began before midnight", () => {
        const data = buildSampleData({
            design: normalizeStatusPageDesign({
                barDays: 30,
                defaultSectionCollapsed: true,
            }),
            state: "outage",
            name: "Acme",
            now: new Date("2026-12-23T00:03:00Z"),
        });
        const [core] = data.monitorGroups;
        const checkout = core.monitors.find(({ id }) => id === "Checkout");

        expect(core.group?.defaultCollapsed).toBe(true);
        expect(checkout?.history.slice(-2)).toMatchObject([
            { status: "major_outage", downtimeMs: 5 * 60_000 },
            {
                status: "major_outage",
                uptime: 0,
                annotation: "Checkout is down",
            },
        ]);
    });
});
