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
const DAY_MINUTES = 24 * 60;
const DAY_MS = DAY_MINUTES * MINUTE_MS;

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

interface SampleIncident {
    id: string;
    title: string;
    severity: "minor" | "major" | "critical";
    startedMinutesAgo: number;
    /** Left out while it is still open. */
    lastedMinutes?: number;
    services: string[];
    messages: string[];
}

const pastSamples: SampleIncident[] = [
    {
        id: "p1",
        title: "Checkout returned intermittent errors",
        severity: "major",
        startedMinutesAgo: 3 * DAY_MINUTES,
        lastedMinutes: 52,
        services: ["Checkout"],
        messages: ["The last deploy was rolled back and checkout is stable."],
    },
    {
        id: "p2",
        title: "Database failover",
        severity: "critical",
        startedMinutesAgo: 12 * DAY_MINUTES,
        lastedMinutes: 38,
        services: ["Database"],
        messages: ["The standby took over and replication caught up."],
    },
    {
        id: "p3",
        title: "Slow API responses",
        severity: "minor",
        startedMinutesAgo: 21 * DAY_MINUTES,
        lastedMinutes: 145,
        services: ["API"],
        messages: ["Response times are back to normal."],
    },
];

const activeSamples: Record<SampleState, SampleIncident[]> = {
    operational: [],
    incident: [
        {
            id: "a1",
            title: "API is slower than usual",
            severity: "minor",
            startedMinutesAgo: 75,
            services: ["API"],
            messages: [
                "Some requests take longer than normal.",
                "Traffic was moved to another region.",
                "Response times look normal again. We are keeping an eye on it.",
            ],
        },
    ],
    outage: [
        {
            id: "a2",
            title: "Checkout is down",
            severity: "critical",
            startedMinutesAgo: 8,
            services: ["Website", "Checkout"],
            messages: ["Payments are failing. Orders already placed are safe."],
        },
    ],
};

function addMinutes(date: Date, minutes: number) {
    return new Date(date.getTime() + minutes * MINUTE_MS);
}

function getStage({ lastedMinutes, messages }: SampleIncident) {
    if (lastedMinutes !== undefined) return "resolved";
    return messages.length > 1 ? "monitoring" : "investigating";
}

function createIncident(sample: SampleIncident, now: Date): Incident {
    const startedAt = addMinutes(now, -sample.startedMinutesAgo);
    return {
        id: sample.id,
        title: sample.title,
        severity: sample.severity,
        status: getStage(sample),
        startedAt,
        endedAt:
            sample.lastedMinutes === undefined
                ? null
                : addMinutes(startedAt, sample.lastedMinutes),
        monitors: sample.services.map((service) => ({
            monitor: { id: service, name: service },
        })),
        activities: sample.messages
            .map((message, index) => ({
                id: `${sample.id}-${index}`,
                message,
                createdAt: addMinutes(startedAt, index * 20),
                type: "update",
            }))
            .reverse(),
        detailsLink: "#",
    };
}

function createUpgrade(now: Date): Maintenance {
    const startAt = addMinutes(now, 2 * DAY_MINUTES);
    return {
        id: "m1",
        title: "Database upgrade",
        description: null,
        status: "scheduled",
        startAt,
        endAt: addMinutes(startAt, 90),
        createdAt: now,
        monitors: [
            {
                monitorId: "Database",
                monitor: { id: "Database", name: "Database" },
            },
        ],
        detailsLink: "#",
    };
}

function createMonitor(
    service: string,
    {
        incidents,
        barDays,
        now,
    }: { incidents: Incident[]; barDays: number; now: Date },
): Monitor {
    const affecting = incidents.filter(({ monitors }) =>
        monitors.some(({ monitor }) => monitor.name === service),
    );
    const history = buildHistory(barDays, affecting, now);
    const current = affecting.find(({ endedAt }) => endedAt === null);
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
}

const sampleGroups = [
    { name: "Core", services: ["Website", "API", "Checkout"] },
    { name: "Data", services: ["Database", "Search"] },
];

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
    const active = activeSamples[state].map((item) =>
        createIncident(item, now),
    );
    const past = pastSamples.map((item) => createIncident(item, now));
    const context = {
        incidents: [...active, ...past],
        barDays: design.barDays,
        now,
    };

    return {
        config: { id: "preview", name, slug: "preview", design },
        overallStatus: active[0]
            ? severityStatus[active[0].severity]
            : "operational",
        monitorGroups: sampleGroups.map((group, order) => ({
            group: {
                id: group.name,
                name: group.name,
                order,
                collapsible: design.defaultSectionCollapsible,
                defaultCollapsed: design.defaultSectionCollapsed,
            },
            monitors: group.services.map((service) =>
                createMonitor(service, context),
            ),
        })),
        activeIssues: active,
        scheduledMaintenances: [createUpgrade(now)],
        pastIncidents: { Recent: past },
        lastUpdated: now.toISOString(),
    };
}
