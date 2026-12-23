import { clampRange } from "@uptimekit/api/lib/time-ranges";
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
        const monitoredMs = getMonitoredMs(dayWindow, now.getTime());
        const [affecting] = incidents.flatMap((incident) => {
            const range = clampRange(
                {
                    startMs: incident.startedAt.getTime(),
                    endMs: (incident.endedAt ?? now).getTime(),
                },
                dayWindow,
            );
            return range ? [{ incident, range }] : [];
        });
        const observedUntilMs =
            now.getTime() < dayWindow.endMs ? now.getTime() : undefined;
        if (!affecting) {
            return {
                date,
                status: "operational",
                uptime: 100,
                monitoredMs,
                observedUntilMs,
            };
        }

        const { incident, range } = affecting;
        const downtimeMs = range.endMs - range.startMs;
        const status = severityStatus[incident.severity];
        return {
            date,
            status,
            uptime: 100 - (downtimeMs / monitoredMs) * 100,
            monitoredMs,
            downtimeMs,
            annotation: incident.title,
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
export function buildSampleData({
    design,
    state,
    name,
    now,
}: {
    design: NormalizedStatusPageDesign;
    state: SampleState;
    name: string;
    now: Date;
}): StatusPageData {
    const ago = (minutes: number) =>
        new Date(now.getTime() - minutes * MINUTE_MS);
    const daysAgo = (days: number) => days * 24 * 60;
    const incident = ({
        id,
        title,
        severity,
        startedAt,
        minutes,
        services,
        messages,
    }: {
        id: string;
        title: string;
        severity: string;
        startedAt: Date;
        /** Leave out for an incident that is still open. */
        minutes?: number;
        services: string[];
        messages: string[];
    }): Incident => ({
        id,
        title,
        severity,
        status:
            minutes !== undefined
                ? "resolved"
                : messages.length > 1
                  ? "monitoring"
                  : "investigating",
        startedAt,
        endedAt:
            minutes === undefined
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
        incident({
            id: "p1",
            title: "Checkout returned intermittent errors",
            severity: "major",
            startedAt: ago(daysAgo(3)),
            minutes: 52,
            services: ["Checkout"],
            messages: [
                "The last deploy was rolled back and checkout is stable.",
            ],
        }),
        incident({
            id: "p2",
            title: "Database failover",
            severity: "critical",
            startedAt: ago(daysAgo(12)),
            minutes: 38,
            services: ["Database"],
            messages: ["The standby took over and replication caught up."],
        }),
        incident({
            id: "p3",
            title: "Slow API responses",
            severity: "minor",
            startedAt: ago(daysAgo(21)),
            minutes: 145,
            services: ["API"],
            messages: ["Response times are back to normal."],
        }),
    ];
    const active = {
        operational: [],
        incident: [
            incident({
                id: "a1",
                title: "API is slower than usual",
                severity: "minor",
                startedAt: ago(75),
                services: ["API"],
                messages: [
                    "Some requests take longer than normal.",
                    "Traffic was moved to another region.",
                    "Response times look normal again. We are keeping an eye on it.",
                ],
            }),
        ],
        outage: [
            incident({
                id: "a2",
                title: "Checkout is down",
                severity: "critical",
                startedAt: ago(8),
                services: ["Website", "Checkout"],
                messages: [
                    "Payments are failing. Orders already placed are safe.",
                ],
            }),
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
        defaultCollapsed: design.defaultSectionCollapsed,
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
