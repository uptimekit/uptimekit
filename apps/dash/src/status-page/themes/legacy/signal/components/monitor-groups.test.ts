import { expect, it } from "vitest";
import type { Monitor, StatusType } from "@/status-page/themes/types";
import { getGroupHistory } from "./utils";

function monitor(status: StatusType, uptime: number): Monitor {
    return {
        id: status,
        name: status,
        currentStatus: status,
        avgUptime: uptime,
        displayStyle: "history",
        history: [
            {
                date: "2026-07-10",
                status,
                uptime,
            },
        ],
    };
}

it("builds the group timeline from the worst monitor state", () => {
    expect(
        getGroupHistory([
            monitor("operational", 100),
            monitor("partial_outage", 95),
        ]),
    ).toMatchObject([{ status: "partial_outage", uptime: 95 }]);
});

it("counts an incident shared by several monitors once", () => {
    const hour = 60 * 60 * 1000;
    const startMs = Date.parse("2026-07-10T00:00:00Z");
    const withOutage = (id: string, from: number, to: number) => {
        const item = monitor("major_outage", 90);
        item.history[0].events = [
            {
                id,
                title: id,
                status: "major_outage",
                link: `/incidents/${id}`,
                startMs: startMs + from * hour,
                endMs: startMs + to * hour,
                ongoing: false,
                impactRanges: [
                    {
                        startMs: startMs + from * hour,
                        endMs: startMs + to * hour,
                    },
                ],
            },
        ];
        return item;
    };

    const [day] = getGroupHistory([
        withOutage("shared", 2, 4),
        withOutage("shared", 2, 4),
        withOutage("earlier", 0, 1),
    ]);

    expect(day.downtimeMs).toBe(3 * hour);
    expect(day.events?.map((event) => event.id)).toEqual(["earlier", "shared"]);
});

it("keeps an outage visible while another monitor is in maintenance", () => {
    const range = { startMs: 0, endMs: 60 * 60 * 1000 };
    const withEvent = (status: "maintenance" | "major_outage") => {
        const item = monitor(status, 100);
        item.history[0].events = [
            {
                ...range,
                id: status,
                title: status,
                status,
                link: "/incidents/1",
                ongoing: false,
                impactRanges: [range],
            },
        ];
        return item;
    };

    const [day] = getGroupHistory([
        withEvent("maintenance"),
        withEvent("major_outage"),
    ]);

    expect(day.downtimeMs).toBe(range.endMs);
    expect(
        day.events?.find((event) => event.id === "major_outage")?.impactRanges,
    ).toEqual([range]);
});
