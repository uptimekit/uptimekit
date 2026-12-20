import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { UptimeDay, UptimeDayEvent } from "@/status-page/themes/types";
import { getDaySummary, UptimeDayPanel } from "./uptime-day-panel";

const HOUR_MS = 60 * 60 * 1000;
const dayStart = Date.parse("2026-11-24T00:00:00Z");

function event(overrides: Partial<UptimeDayEvent>): UptimeDayEvent {
    return {
        id: "incident",
        title: "Queue backlog",
        status: "partial_outage",
        link: "/incidents/incident",
        startMs: dayStart + 6 * HOUR_MS,
        endMs: dayStart + 12 * HOUR_MS,
        ongoing: false,
        ...overrides,
    };
}

function render(day: Partial<UptimeDay>) {
    return renderToStaticMarkup(
        createElement(UptimeDayPanel, {
            day: {
                date: "2026-11-24",
                status: "operational",
                uptime: 100,
                ...day,
            },
            totalDays: 90,
        }),
    );
}

describe("UptimeDayPanel", () => {
    it("places an incident on the 24 hour timeline and links to it", () => {
        const html = render({
            status: "partial_outage",
            downtimeMs: 6 * HOUR_MS,
            events: [event({})],
        });

        expect(html).toContain("November 24, 2026");
        expect(html).toContain("6h affected");
        expect(html).toContain("6:00 AM – 12:00 PM UTC");
        expect(html).toContain('href="/incidents/incident"');
        expect(html).toContain("left:25%;width:25%");
    });

    it("leaves the hours that have not happened yet empty", () => {
        const html = render({ observedUntilMs: dayStart + 12 * HOUR_MS });

        expect(html).toContain("No downtime reported");
        expect(html).toContain("width:50%");
    });

    it("shows an open incident as ongoing", () => {
        expect(render({ events: [event({ ongoing: true })] })).toContain(
            "6:00 AM UTC – ongoing",
        );
    });
});

describe("getDaySummary", () => {
    it("does not report maintenance as downtime", () => {
        expect(
            getDaySummary({
                date: "2026-11-24",
                status: "maintenance",
                uptime: 100,
                maintenanceMs: 2 * HOUR_MS,
                events: [event({ status: "maintenance" })],
            }),
        ).toBe("No downtime · 2h maintenance");
    });

    it("describes days without events by their status", () => {
        const day = { date: "2026-11-24", uptime: 100 };
        expect(getDaySummary({ ...day, status: "operational" })).toBe(
            "No downtime reported",
        );
        expect(getDaySummary({ ...day, status: "unknown" })).toBe(
            "No data for this day",
        );
    });
});
