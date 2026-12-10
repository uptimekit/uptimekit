import { describe, expect, it } from "vitest";
import type { Maintenance } from "@/status-page/themes/types";
import {
    formatEventDate,
    formatEventDateTime,
    formatWithSharedFormat,
    getEventStatus,
    isIncidentOver,
    maintenanceToIncident,
} from "./status-event";

describe("status event semantics", () => {
    it.each([
        ["critical", undefined, "major_outage"],
        ["major", undefined, "partial_outage"],
        ["minor", undefined, "degraded"],
        ["maintenance", "scheduled", "maintenance_scheduled"],
        ["maintenance", "completed", "maintenance_completed"],
    ])("maps %s/%s to %s", (severity, status, expected) => {
        expect(getEventStatus(severity, status)).toBe(expected);
    });

    it("adapts maintenance to the shared incident presentation model", () => {
        const maintenance: Maintenance = {
            id: "maintenance-1",
            title: "Database upgrade",
            description: "Planned maintenance",
            status: "scheduled",
            startAt: new Date("2026-08-07T20:00:00Z"),
            endAt: new Date("2026-08-07T21:00:00Z"),
            createdAt: new Date("2026-08-01T10:00:00Z"),
            monitors: [
                {
                    monitorId: "monitor-1",
                    monitor: { id: "monitor-1", name: "API" },
                },
            ],
            detailsLink: "/incidents/maintenance-1",
        };

        expect(maintenanceToIncident(maintenance)).toMatchObject({
            id: "maintenance-1",
            severity: "maintenance",
            startedAt: maintenance.startAt,
            description: "Planned maintenance",
            endedAt: maintenance.endAt,
            activities: [],
        });
        expect(isIncidentOver(maintenanceToIncident(maintenance))).toBe(false);
        expect(
            isIncidentOver(
                maintenanceToIncident({ ...maintenance, status: "completed" }),
            ),
        ).toBe(true);
    });

    it("formats public event dates in UTC", () => {
        const date = new Date("2026-08-07T23:30:00-07:00");

        expect(formatEventDate(date)).toBe("Aug 8, 2026");
        expect(formatEventDateTime(date)).toContain("Aug 8");
    });
});

const utcDayFormat = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
});

describe("formatWithSharedFormat", () => {
    it("formats dates, ISO strings and timestamps alike", () => {
        const iso = "2026-03-04T12:00:00.000Z";

        expect(formatWithSharedFormat(utcDayFormat, iso)).toBe("Mar 4");
        expect(formatWithSharedFormat(utcDayFormat, new Date(iso))).toBe(
            "Mar 4",
        );
        expect(
            formatWithSharedFormat(utcDayFormat, new Date(iso).getTime()),
        ).toBe("Mar 4");
    });

    // Intl.DateTimeFormat#format throws a RangeError on invalid dates, which
    // would take down the whole status page render.
    it("returns 'Invalid Date' instead of throwing", () => {
        expect(formatWithSharedFormat(utcDayFormat, "not a date")).toBe(
            "Invalid Date",
        );
        expect(formatEventDate(new Date(Number.NaN))).toBe("Invalid Date");
        expect(formatEventDateTime(new Date(Number.NaN))).toBe("Invalid Date");
    });
});
