import { describe, expect, it } from "vitest";
import type {
    Incident,
    Monitor,
    StatusPageData,
    StatusType,
} from "@/status-page/themes/types";
import { getStage, joinNames, summarizePage } from "./summary";

function incident(overrides: Partial<Incident>): Incident {
    return {
        id: "incident",
        title: "Incident",
        status: "investigating",
        severity: "minor",
        startedAt: new Date("2026-12-01T10:00:00Z"),
        endedAt: null,
        monitors: [],
        activities: [],
        detailsLink: "/incidents/incident",
        ...overrides,
    };
}

function monitor(name: string, currentStatus: StatusType): Monitor {
    return {
        id: name,
        name,
        currentStatus,
        avgUptime: 100,
        history: [],
        displayStyle: "history",
    };
}

function page(
    monitors: Monitor[],
    activeIssues: Incident[] = [],
    overallStatus: StatusType = "operational",
): Pick<StatusPageData, "activeIssues" | "monitorGroups" | "overallStatus"> {
    return {
        activeIssues,
        overallStatus,
        monitorGroups: [{ group: null, monitors }],
    };
}

describe("summarizePage", () => {
    it("leads with the worst incident, not the newest event", () => {
        const outage = incident({
            id: "outage",
            title: "Checkout is down",
            severity: "critical",
            monitors: [{ monitor: { id: "checkout", name: "Checkout" } }],
        });
        const maintenance = incident({
            id: "maintenance",
            severity: "maintenance",
            status: "in_progress",
            startedAt: new Date("2026-12-01T12:00:00Z"),
        });
        const summary = summarizePage(
            page(
                [
                    monitor("Checkout", "major_outage"),
                    monitor("API", "operational"),
                ],
                [maintenance, outage],
                "major_outage",
            ),
        );

        expect(summary.incident?.id).toBe("outage");
        expect(summary.status).toBe("major_outage");
        expect(summary.detail).toBe(
            "Checkout is affected. 1 of 2 services are operational.",
        );
        expect(summary.others.map(({ id }) => id)).toEqual(["maintenance"]);
    });

    it("names a service that is down without an incident", () => {
        expect(
            summarizePage(
                page(
                    [
                        monitor("GitHub", "degraded"),
                        monitor("API", "operational"),
                    ],
                    [],
                    "degraded",
                ),
            ).title,
        ).toBe("GitHub has a problem");
    });

    it("handles a page without services", () => {
        expect(summarizePage(page([], [], "unknown"))).toMatchObject({
            title: "Waiting for the first checks",
            detail: "",
        });
    });
});

describe("joinNames", () => {
    it("shortens long lists", () => {
        expect(joinNames(["A"])).toBe("A");
        expect(joinNames(["A", "B", "C"])).toBe("A, B and C");
        expect(joinNames(["A", "B", "C", "D", "E"])).toBe("A, B, C and 2 more");
    });
});

describe("getStage", () => {
    it("follows an incident to its end and skips maintenance", () => {
        expect(getStage(incident({ status: "monitoring" }))).toBe(2);
        expect(
            getStage(incident({ status: "resolved", endedAt: new Date() })),
        ).toBe(3);
        expect(
            getStage(
                incident({ severity: "maintenance", status: "in_progress" }),
            ),
        ).toBe(-1);
    });
});
