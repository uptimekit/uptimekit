import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { UptimeDay, UptimeDayEvent } from "@/status-page/themes/types";
import { getDaySummary, UptimeDayPanel } from "./uptime-day-panel";

const HOUR_MS = 60 * 60 * 1000;
const dayStart = Date.parse("2026-11-24T00:00:00Z");

function event(overrides: Partial<UptimeDayEvent>): UptimeDayEvent {
    const item = {
        id: "incident",
        title: "Queue backlog",
        status: "partial_outage" as const,
        link: "/incidents/incident",
        startMs: dayStart + 6 * HOUR_MS,
        endMs: dayStart + 12 * HOUR_MS,
        ongoing: false,
        ...overrides,
    };
    return {
        impactRanges: [{ startMs: item.startMs, endMs: item.endMs }],
        ...item,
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

        expect(html).toContain("Tuesday, Nov 24, 2026");
        expect(html).toContain("6h affected");
        expect(html).toContain("6:00 AM – 12:00 PM UTC");
        expect(html).toContain('href="/incidents/incident"');
        expect(html).toContain("left:25%;width:25%");
    });

    it("leaves the hours that have not happened yet empty", () => {
        const html = render({
            observedUntilMs: dayStart + 12 * HOUR_MS,
            events: [event({})],
        });

        expect(html).toContain('style="width:50%"');
    });

    it("draws the timeline on a day without events too", () => {
        const html = render({});

        expect(html).toContain("No downtime reported");
        expect(html).toContain('style="width:100%"');
        expect(html).toContain("12 PM");
    });

    it("does not call a day without data operational", () => {
        const html = render({ status: "unknown" });

        expect(html).toContain("No data for this day");
        expect(html).not.toContain("bg-status-operational");
    });

    it("does not draw maintenance planned for later today", () => {
        const planned = {
            startMs: dayStart + 18 * HOUR_MS,
            endMs: dayStart + 24 * HOUR_MS,
        };
        const html = render({
            observedUntilMs: dayStart + 12 * HOUR_MS,
            events: [event({ ...planned, status: "maintenance" })],
        });

        expect(html).toContain("6:00 PM – 12:00 AM UTC");
        expect(html).not.toContain("left:75%;width");
    });

    it("draws an incident only where its monitor was not in maintenance", () => {
        const html = render({
            events: [
                event({
                    impactRanges: [
                        {
                            startMs: dayStart + 6 * HOUR_MS,
                            endMs: dayStart + 9 * HOUR_MS,
                        },
                    ],
                }),
            ],
        });

        expect(html).toContain("left:25%;width:12.5%");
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
