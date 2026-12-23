import { describe, expect, it } from "vitest";
import {
    getIncidentStatus,
    getMonitorStatusLook,
    isIncidentOver,
} from "./status";

const now = new Date("2026-12-23T12:00:00Z");
const at = (time: string) => `2026-12-23T${time}:00Z`;

describe("getIncidentStatus", () => {
    it("works out maintenance from its times", () => {
        const maintenance = {
            severity: "maintenance",
            status: "investigating",
            startedAt: at("11:00"),
        };
        expect(getIncidentStatus(maintenance, now)).toBe("in_progress");
        expect(
            getIncidentStatus({ ...maintenance, startedAt: at("13:00") }, now),
        ).toBe("scheduled");
        expect(
            getIncidentStatus(
                { ...maintenance, plannedEndAt: at("11:30") },
                now,
            ),
        ).toBe("completed");
        expect(
            getIncidentStatus({ ...maintenance, endedAt: at("11:10") }, now),
        ).toBe("completed");
    });

    it("keeps an incident's own status until it ended", () => {
        const incident = {
            severity: "major",
            status: "monitoring",
            startedAt: at("11:00"),
        };
        expect(getIncidentStatus(incident, now)).toBe("monitoring");
        expect(
            getIncidentStatus({ ...incident, endedAt: at("11:30") }, now),
        ).toBe("resolved");
    });
});

describe("isIncidentOver", () => {
    it("counts maintenance as over once its planned end passed", () => {
        const maintenance = {
            severity: "maintenance",
            status: "investigating",
            startedAt: at("10:00"),
            plannedEndAt: at("11:30"),
        };
        expect(isIncidentOver(maintenance, now)).toBe(true);
        expect(
            isIncidentOver({ ...maintenance, plannedEndAt: at("12:30") }, now),
        ).toBe(false);
        expect(isIncidentOver({ ...maintenance, severity: "major" }, now)).toBe(
            false,
        );
    });
});

describe("getMonitorStatusLook", () => {
    it("puts paused and external before the last known status", () => {
        const monitor = { status: "down", active: true, type: "http" };
        expect(getMonitorStatusLook(monitor).label).toBe("Down");
        expect(getMonitorStatusLook({ ...monitor, active: false }).label).toBe(
            "Paused",
        );
        expect(
            getMonitorStatusLook({ ...monitor, type: "instatus" }).label,
        ).toBe("External");
    });
});
