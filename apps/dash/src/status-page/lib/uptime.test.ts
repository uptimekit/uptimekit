import { describe, expect, it } from "vitest";
import {
    buildUptimeSegments,
    calculateBarSegments,
    formatTooltipDate,
    getAverageUptime,
    getDayWindow,
    getMonitoredMs,
    getNewestEvent,
    parseDuration,
} from "./uptime";

describe("shared uptime behavior", () => {
    it("parses and segments uptime history consistently", () => {
        expect(parseDuration("1h 5m 3s down")).toBe(3_903_000);
        expect(
            buildUptimeSegments([
                { date: "2026-08-01", status: "operational", uptime: 100 },
                { date: "2026-08-02", status: "operational", uptime: 100 },
                { date: "2026-08-03", status: "degraded", uptime: 99 },
            ]),
        ).toEqual([
            { start: 0, length: 2, status: "operational" },
            { start: 2, length: 1, status: "degraded" },
        ]);
    });

    it("uses the same stacked-bar calculation for every theme", () => {
        const segments = calculateBarSegments({
            date: "2026-08-03",
            status: "major_outage",
            uptime: 50,
            downtimeMs: 12 * 60 * 60 * 1000,
        });

        expect(segments.uptime).toBe(50);
        expect(segments.critical).toBe(50);
    });

    it("counts today only up to now, without its maintenance", () => {
        const hour = 60 * 60 * 1000;
        const day = getDayWindow("2026-08-03");
        const at = (hours: number) => day.startMs + hours * hour;
        const maintenance = { startMs: at(1), endMs: at(5) };

        expect(getMonitoredMs(day, at(30))).toBe(24 * hour);
        expect(getMonitoredMs(day, at(30), [maintenance])).toBe(20 * hour);
        expect(getMonitoredMs(day, at(2))).toBe(2 * hour);
        // Only the hour of maintenance that already passed is left out.
        expect(getMonitoredMs(day, at(2), [maintenance])).toBe(hour);
        expect(getMonitoredMs(day, at(0))).toBe(0);
    });

    it("weighs each day by the hours it was watched", () => {
        const hour = 60 * 60 * 1000;
        const day = (uptime: number, hours: number) => ({
            date: "2026-08-03",
            status: "operational" as const,
            uptime,
            monitoredMs: hours * hour,
        });

        // One hour down out of 26 watched.
        expect(getAverageUptime([day(100, 24), day(50, 2)])).toBeCloseTo(
            (25 / 26) * 100,
        );
        expect(getAverageUptime([day(100, 0)])).toBe(100);
    });

    it("draws today's bar over the hours that have passed", () => {
        const hour = 60 * 60 * 1000;
        const { startMs } = getDayWindow("2026-08-03");
        const today = {
            date: "2026-08-03",
            uptime: 0,
            observedUntilMs: startMs + 2 * hour,
        };

        expect(
            calculateBarSegments({
                ...today,
                status: "major_outage",
                downtimeMs: 2 * hour,
            }),
        ).toMatchObject({ critical: 100, uptime: 0 });
        // Planned until later, but only one of the two hours was maintenance.
        expect(
            calculateBarSegments({
                ...today,
                status: "maintenance",
                maintenanceMs: 5 * hour,
                monitoredMs: hour,
            }),
        ).toMatchObject({ maintenance: 50, uptime: 50 });
    });

    it("formats date-only values in UTC", () => {
        expect(formatTooltipDate("2026-08-07")).toContain("Aug 7, 2026");
    });
});

describe("getNewestEvent", () => {
    it("picks the event that started last across outages and maintenance", () => {
        expect(
            getNewestEvent([
                { id: "outage", startedAt: "2026-10-22T09:00:00Z" },
                {
                    id: "maintenance",
                    startedAt: new Date("2026-10-22T14:00:00Z"),
                },
                { id: "older", startedAt: "2026-10-21T23:00:00Z" },
            ])?.id,
        ).toBe("maintenance");
    });

    it("returns nothing for a day without events", () => {
        expect(getNewestEvent([])).toBeUndefined();
    });
});
