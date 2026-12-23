import { describe, expect, it } from "vitest";
import type { Maintenance } from "@/status-page/themes/types";
import {
    formatEventDate,
    formatEventDateTime,
    getEventStatus,
    isDashboardLog,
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

    it.each([
        ["event", "Published to 1 status page", true],
        ["comment", "Incident resolved by Sam", true],
        ["comment", "Incident resolved by rolling back", false],
        ["comment", "Traffic was moved.", false],
        ["update", "Incident resolved by Sam", false],
    ])(
        "knows whether the dashboard wrote %s '%s'",
        (type, message, expected) => {
            expect(isDashboardLog({ type, message }, "Sam")).toBe(expected);
        },
    );

    it("hides a name when the author is unknown", () => {
        const message = "Incident resolved by Sam";
        expect(isDashboardLog({ type: "comment", message }, undefined)).toBe(
            true,
        );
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
