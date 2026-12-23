import {
    getAverageUptime,
    getDayWindow,
    getMonitoredMs,
} from "@/status-page/lib/uptime";
import type {
    Incident,
    Maintenance,
    Monitor,
    NormalizedStatusPageDesign,
    StatusPageData,
    StatusType,
    UptimeDay,
} from "@/status-page/themes/types";

export type SampleState = "operational" | "incident" | "outage";

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

const severityStatus: Record<string, StatusType> = {
    minor: "degraded",
    major: "partial_outage",
    critical: "major_outage",
};

function buildHistory(
    days: number,
    incidents: Incident[],
    now: Date,
): UptimeDay[] {
    return Array.from({ length: days }, (_, index) => {
        const date = new Date(now.getTime() - (days - 1 - index) * DAY_MS)
            .toISOString()
            .slice(0, 10);
        const dayWindow = getDayWindow(date);
        const { startMs, endMs } = dayWindow;
        const monitoredMs = getMonitoredMs(dayWindow, now.getTime());
        const incident = incidents.find(({ startedAt }) => {
            const time = startedAt.getTime();
            return time >= startMs && time < endMs;
        });
        const observedUntilMs =
            now.getTime() < endMs ? now.getTime() : undefined;
        if (!incident) {
            return {
                date,
                status: "operational",
                uptime: 100,
                monitoredMs,
                observedUntilMs,
            };
        }

        const range = {
            startMs: incident.startedAt.getTime(),
            endMs: Math.min(endMs, (incident.endedAt ?? now).getTime()),
        };
        const downtimeMs = range.endMs - range.startMs;
        const status = severityStatus[incident.severity];
        return {
            date,
            status,
            uptime: 100 - (downtimeMs / monitoredMs) * 100,
            monitoredMs,
            downtimeMs,
            observedUntilMs,
            events: [
                {
                    ...range,
                    id: incident.id,
                    title: incident.title,
                    status,
                    link: incident.detailsLink,
                    ongoing: !incident.endedAt,
                    impactRanges: [range],
                },
            ],
        };
    });
}

/** What a page looks like on a good and on a bad day, for the settings preview. */
export function buildSampleData(
    design: NormalizedStatusPageDesign,
    state: SampleState,
    name: string,
    now: Date,
): StatusPageData {
    const ago = (minutes: number) =>
        new Date(now.getTime() - minutes * MINUTE_MS);
    const daysAgo = (days: number) => days * 24 * 60;
    const incident = (
        id: string,
        title: string,
        severity: string,
        startedAt: Date,
        minutes: number | null,
        services: string[],
        messages: string[],
    ): Incident => ({
        id,
        title,
        severity,
        status:
            minutes !== null
                ? "resolved"
                : messages.length > 1
                  ? "monitoring"
                  : "investigating",
        startedAt,
        endedAt:
            minutes === null
                ? null
                : new Date(startedAt.getTime() + minutes * MINUTE_MS),
        monitors: services.map((service) => ({
            monitor: { id: service, name: service },
        })),
        activities: messages
            .map((message, index) => ({
                id: `${id}-${index}`,
                message,
                createdAt: new Date(
                    startedAt.getTime() + index * 20 * MINUTE_MS,
                ),
                type: "update",
            }))
            .reverse(),
        detailsLink: "#",
    });

    const past = [
        incident(
            "p1",
            "Checkout returned intermittent errors",
            "major",
            ago(daysAgo(3)),
            52,
            ["Checkout"],
            ["The last deploy was rolled back and checkout is stable."],
        ),
        incident(
            "p2",
            "Database failover",
            "critical",
            ago(daysAgo(12)),
            38,
            ["Database"],
            ["The standby took over and replication caught up."],
        ),
        incident(
            "p3",
            "Slow API responses",
            "minor",
            ago(daysAgo(21)),
            145,
            ["API"],
            ["Response times are back to normal."],
        ),
    ];
    const active = {
        operational: [],
        incident: [
            incident(
                "a1",
                "API is slower than usual",
                "minor",
                ago(75),
                null,
                ["API"],
                [
                    "Some requests take longer than normal.",
                    "Traffic was moved to another region.",
                    "Response times look normal again. We are keeping an eye on it.",
                ],
            ),
        ],
        outage: [
            incident(
                "a2",
                "Checkout is down",
                "critical",
                ago(8),
                null,
                ["Website", "Checkout"],
                ["Payments are failing. Orders already placed are safe."],
            ),
        ],
    }[state];
    const upgrade: Maintenance = {
        id: "m1",
        title: "Database upgrade",
        description: null,
        status: "scheduled",
        startAt: ago(-daysAgo(2)),
        endAt: ago(-daysAgo(2) - 90),
        createdAt: now,
        monitors: [
            {
                monitorId: "Database",
                monitor: { id: "Database", name: "Database" },
            },
        ],
        detailsLink: "#",
    };

    const monitor = (service: string): Monitor => {
        const affecting = (list: Incident[]) =>
            list.filter(({ monitors }) =>
                monitors.some(({ monitor }) => monitor.name === service),
            );
        const history = buildHistory(
            design.barDays,
            [...affecting(active), ...affecting(past)],
            now,
        );
        const [current] = affecting(active);
        return {
            id: service,
            name: service,
            currentStatus: current
                ? severityStatus[current.severity]
                : "operational",
            avgUptime: getAverageUptime(history),
            history,
            displayStyle: "history",
        };
    };
    const group = (id: string, order: number) => ({
        id,
        name: id,
        order,
        collapsible: design.defaultSectionCollapsible,
        defaultCollapsed: false,
    });

    return {
        config: { id: "preview", name, slug: "preview", design },
        overallStatus: active[0]
            ? severityStatus[active[0].severity]
            : "operational",
        monitorGroups: [
            {
                group: group("Core", 0),
                monitors: ["Website", "API", "Checkout"].map(monitor),
            },
            {
                group: group("Data", 1),
                monitors: ["Database", "Search"].map(monitor),
            },
        ],
        activeIssues: active,
        scheduledMaintenances: [upgrade],
        pastIncidents: { Recent: past },
        lastUpdated: now.toISOString(),
    };
}
