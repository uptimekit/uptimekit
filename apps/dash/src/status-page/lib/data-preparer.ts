import {
    clampRange,
    mergeRanges,
    subtractRanges,
    sumRanges,
    type TimeRange,
} from "@uptimekit/api/lib/time-ranges";
import type {
    Monitor,
    MonitorGroup,
    StatusPageData,
    StatusType,
    UptimeDay,
    UptimeDayEvent,
} from "@/status-page/themes/types";

import {
    getActiveMaintenances,
    getActiveStatusPageReports,
    getMaintenanceHistory,
    getScheduledMaintenances,
    getStatusPageEvents,
    getStatusPageReports,
    type StatusPageRecord,
} from "./db-queries";
import { getExternalMonitorStatus, isExternalMonitor } from "./external-status";
import { buildPath } from "./route-utils";
import {
    normalizeStatusPageDesign,
    prepareStatusPageConfig,
} from "./status-page-config";
import { calculateAggregateStatus } from "./status-utils";
import { createTtlCache } from "./ttl-cache";
import { formatDuration, getDayWindow, getNewestEvent } from "./uptime";

const DAY_MS = 24 * 60 * 60 * 1000;

// Public status pages see their heaviest traffic during outages, exactly when
// the database is under the most pressure. A short TTL bounds staleness while
// collapsing a burst of visits into one computation per page.
const STATUS_PAGE_DATA_TTL_MS = 15_000;
const statusPageDataCache = createTtlCache<StatusPageData>({
    ttlMs: STATUS_PAGE_DATA_TTL_MS,
    maxEntries: 500,
});

export function getStatusPageData(
    pageConfig: StatusPageRecord,
    routeSlug?: string,
): Promise<StatusPageData> {
    return statusPageDataCache.get(
        `${pageConfig.id}\u001f${routeSlug ?? ""}`,
        () => prepareStatusPageData(pageConfig, routeSlug),
    );
}

function buildOperationalHistory(days = 90, endDate?: string): UptimeDay[] {
    const result: UptimeDay[] = [];
    let now: Date;
    if (endDate) {
        now = new Date(endDate);
    } else {
        const today = new Date();
        now = new Date(
            Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                today.getUTCDate(),
            ),
        );
    }

    for (let i = days - 1; i >= 0; i--) {
        const d = new Date(now);
        d.setUTCDate(d.getUTCDate() - i);
        const dateStr = d.toISOString().split("T")[0];

        result.push({
            date: dateStr,
            status: "operational",
            uptime: 100,
            downtimeMs: 0,
        });
    }
    return result;
}

function getOverlapRange(
    startAt: Date | string,
    endAt: Date | string | null | undefined,
    dayWindow: TimeRange,
    nowMs: number,
): TimeRange | null {
    return clampRange(
        {
            startMs: new Date(startAt).getTime(),
            endMs: endAt ? new Date(endAt).getTime() : nowMs,
        },
        dayWindow,
    );
}

function getIncidentStatus(severity: string): StatusType {
    switch (severity) {
        case "minor":
        case "degraded":
            return "degraded";
        case "major":
            return "partial_outage";
        case "critical":
            return "major_outage";
        default:
            return "major_outage";
    }
}

function getWorstIncidentStatus(reports: { severity: string }[]): StatusType {
    const rank: Record<StatusType, number> = {
        operational: 0,
        degraded: 1,
        partial_outage: 2,
        major_outage: 3,
        maintenance: 0,
        maintenance_scheduled: 0,
        maintenance_completed: 0,
        unknown: 0,
    };

    return reports.reduce<StatusType>((worstStatus, report) => {
        const currentStatus = getIncidentStatus(report.severity);

        return rank[currentStatus] > rank[worstStatus]
            ? currentStatus
            : worstStatus;
    }, "operational");
}

export async function prepareStatusPageData(
    pageConfig: StatusPageRecord,
    routeSlug?: string,
): Promise<StatusPageData> {
    const design = normalizeStatusPageDesign(pageConfig.design);
    const { barDays } = design;
    const [
        activeReports,
        activeMaintenances,
        scheduledMaintenances,
        reports,
        maintenances,
        events,
    ] = await Promise.all([
        getActiveStatusPageReports(pageConfig.id),
        getActiveMaintenances(pageConfig.id),
        getScheduledMaintenances(pageConfig.id),
        getStatusPageReports(pageConfig.id),
        getMaintenanceHistory(pageConfig.id),
        getStatusPageEvents(pageConfig.id, barDays),
    ]);

    const combinedActive = [
        ...activeReports.map((r) => ({
            id: r.id,
            title: r.title,
            description: r.description,
            status: r.status,
            severity: r.severity,
            startedAt: r.startedAt,
            endedAt: r.endedAt,
            monitors: r.affectedMonitors.map((am) => ({
                monitor: am.monitor,
            })),
            activities: r.updates.map((u) => ({
                id: u.id,
                message: u.message,
                createdAt: u.createdAt,
                type: "update",
            })),
            detailsLink: buildPath(`/incidents/${r.id}`, routeSlug),
        })),
        ...activeMaintenances.map((m) => ({
            id: m.id,
            title: m.title,
            description: m.description,
            status: m.status,
            severity: "maintenance",
            startedAt: m.startAt,
            endedAt: m.endAt,
            monitors: m.monitors,
            activities: m.updates.map((u) => ({
                id: u.id,
                message: u.message,
                createdAt: u.createdAt,
                type: u.type,
            })),
            detailsLink: buildPath(`/incidents/${m.id}`, routeSlug),
        })),
    ].sort(
        (a, b) =>
            new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
    );

    const pastIncidents = [
        ...reports.map((r) => ({
            id: r.id,
            title: r.title,
            description: r.description,
            status: r.status,
            severity: r.severity,
            startedAt: r.startedAt,
            endedAt: r.endedAt,
            monitors: r.affectedMonitors.map((am) => ({
                monitor: am.monitor,
            })),
            activities: r.updates.map((u) => ({
                id: u.id,
                message: u.message,
                createdAt: u.createdAt,
                type: "update",
            })),
            detailsLink: buildPath(`/incidents/${r.id}`, routeSlug),
        })),
        ...maintenances.map((m) => ({
            id: m.id,
            title: m.title,
            description: m.description,
            status: m.status,
            severity: "maintenance",
            startedAt: m.startAt,
            endedAt: m.endAt,
            monitors: m.monitors.map((mm) => ({ monitor: mm.monitor })),
            activities: m.updates.map((u) => ({
                id: u.id,
                message: u.message,
                createdAt: u.createdAt,
                type: u.type,
            })),
            detailsLink: buildPath(`/incidents/${m.id}`, routeSlug),
        })),
    ].sort(
        (a, b) =>
            new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
    );

    const nowMs = Date.now();
    const monitorsData = await Promise.all(
        pageConfig.monitors.map(async (pm) => {
            let currentStatus: StatusType = "operational";

            const isUnderMaintenance = activeMaintenances.some((m) =>
                m.monitors.some((mm) => mm.monitorId === pm.monitorId),
            );
            if (isUnderMaintenance) {
                currentStatus = "maintenance";
            }

            const activeReport = activeReports.find((r) =>
                r.affectedMonitors.some((am) => am.monitorId === pm.monitorId),
            );

            if (activeReport) {
                switch (activeReport.severity) {
                    case "minor":
                    case "degraded":
                        currentStatus = "degraded";
                        break;
                    case "major":
                        currentStatus = "partial_outage";
                        break;
                    case "critical":
                        currentStatus = "major_outage";
                        break;
                    default:
                        currentStatus = "major_outage";
                }
            }

            // internal monitors follow published incidents only; workers raise
            // those, so a raw failing check never shows here on its own
            if (
                currentStatus === "operational" &&
                isExternalMonitor(pm.monitor)
            ) {
                currentStatus =
                    (await getExternalMonitorStatus(pm.monitor)) ?? "unknown";
            }

            let history = buildOperationalHistory(barDays);

            history = history.map((day) => {
                const dayWindow = getDayWindow(day.date);
                const isToday = nowMs < dayWindow.endMs;

                const maintenanceItems = events.maintenances.flatMap((m) => {
                    const affectsMonitor = m.monitors.some(
                        (mm) => mm.monitorId === pm.monitorId,
                    );
                    if (!affectsMonitor) return [];

                    const range = getOverlapRange(
                        m.startAt,
                        m.endAt,
                        dayWindow,
                        nowMs,
                    );

                    return range
                        ? [
                              {
                                  range,
                                  title: m.title,
                                  id: m.id,
                                  startedAt: m.startAt,
                                  endAt: m.endAt,
                              },
                          ]
                        : [];
                });
                const maintenanceRanges = maintenanceItems.map(
                    (item) => item.range,
                );
                const mergedMaintenanceRanges = mergeRanges(maintenanceRanges);
                const maintenanceMs = sumRanges(mergedMaintenanceRanges);
                const monitoredMs = Math.max(0, DAY_MS - maintenanceMs);
                const reportRanges: TimeRange[] = [];
                const reportsOutsideMaintenance: typeof events.reports = [];
                const dayEvents: (UptimeDayEvent & {
                    startedAt: Date | string;
                })[] = maintenanceItems.map((item) => ({
                    ...item.range,
                    id: item.id,
                    title: item.title,
                    status: "maintenance",
                    link: buildPath(`/incidents/${item.id}`, routeSlug),
                    ongoing: isToday && !item.endAt,
                    impactRanges: [item.range],
                    startedAt: item.startedAt,
                }));

                for (const r of events.reports) {
                    const affectsMonitor = r.affectedMonitors.some(
                        (am) => am.monitorId === pm.monitorId,
                    );
                    if (!affectsMonitor) continue;

                    const range = getOverlapRange(
                        r.startedAt,
                        r.endedAt,
                        dayWindow,
                        nowMs,
                    );
                    if (!range) continue;

                    const rangesOutsideMaintenance = subtractRanges(
                        [range],
                        mergedMaintenanceRanges,
                    );
                    dayEvents.push({
                        ...range,
                        id: r.id,
                        title: r.title,
                        status: getIncidentStatus(r.severity),
                        link: buildPath(`/incidents/${r.id}`, routeSlug),
                        ongoing: isToday && !r.endedAt,
                        impactRanges: rangesOutsideMaintenance,
                        startedAt: r.startedAt,
                    });
                    if (rangesOutsideMaintenance.length === 0) continue;

                    reportRanges.push(...rangesOutsideMaintenance);
                    reportsOutsideMaintenance.push(r);
                }

                const totalIncidentMs = Math.min(
                    monitoredMs,
                    sumRanges(mergeRanges(reportRanges)),
                );
                const uptime =
                    monitoredMs > 0
                        ? Math.max(
                              0,
                              ((monitoredMs - totalIncidentMs) / monitoredMs) *
                                  100,
                          )
                        : 100;
                const newestEvent = getNewestEvent(dayEvents);
                const incidentLink = newestEvent?.link;
                const details = {
                    ...day,
                    observedUntilMs: isToday ? nowMs : undefined,
                    events: dayEvents
                        .map(({ startedAt: _, ...event }) => event)
                        .sort((a, b) => a.startMs - b.startMs),
                };

                if (totalIncidentMs > 0) {
                    const annotation = Array.from(
                        new Set(
                            reportsOutsideMaintenance.flatMap((report) =>
                                report.title ? [report.title] : [],
                            ),
                        ),
                    ).join("\n");

                    return {
                        ...details,
                        status: getWorstIncidentStatus(
                            reportsOutsideMaintenance,
                        ),
                        uptime,
                        annotation,
                        incidentLink,
                        downtimeMs: totalIncidentMs,
                        maintenanceMs,
                        monitoredMs,
                        duration: formatDuration(totalIncidentMs),
                    };
                }

                // Maintenance planned for later today has not affected today yet.
                const hasMaintenanceStarted = maintenanceItems.some(
                    ({ range }) => range.startMs <= nowMs,
                );
                if (hasMaintenanceStarted) {
                    const annotation = Array.from(
                        new Set(
                            maintenanceItems.flatMap((item) =>
                                item.title ? [item.title] : [],
                            ),
                        ),
                    ).join("\n");

                    return {
                        ...details,
                        status: "maintenance" as const,
                        uptime: 100,
                        annotation,
                        incidentLink,
                        maintenanceMs,
                        monitoredMs,
                        duration: formatDuration(maintenanceMs),
                    };
                }

                return details;
            });

            const totalMonitoredMs = history.reduce(
                (total, day) => total + (day.monitoredMs ?? DAY_MS),
                0,
            );
            const totalUptimeMs = history.reduce(
                (total, day) =>
                    total + ((day.monitoredMs ?? DAY_MS) * day.uptime) / 100,
                0,
            );
            const avgUptime =
                totalMonitoredMs > 0
                    ? (totalUptimeMs / totalMonitoredMs) * 100
                    : 100;

            return {
                id: pm.monitor.id,
                name: pm.monitor.name,
                history,
                avgUptime,
                currentStatus,
                group: pm.group,
                displayStyle: isExternalMonitor(pm.monitor)
                    ? "status"
                    : pm.style || "history",
                description: pm.description,
            };
        }),
    );

    const monitorsByGroup = monitorsData.reduce(
        (acc, monitor) => {
            const groupId = monitor.group?.id || "ungrouped";
            if (!acc[groupId]) {
                acc[groupId] = {
                    group: monitor.group,
                    monitors: [],
                };
            }
            acc[groupId].monitors.push(monitor);
            return acc;
        },
        {} as Record<
            string,
            {
                group: (typeof monitorsData)[0]["group"];
                monitors: typeof monitorsData;
            }
        >,
    );

    const sortedGroups = (
        Object.values(monitorsByGroup) as {
            group: MonitorGroup | null;
            monitors: Monitor[];
        }[]
    ).sort((a, b) => {
        if (!a.group) return -1;
        if (!b.group) return 1;
        return (a.group.order ?? 0) - (b.group.order ?? 0);
    });

    const worstStatus = calculateAggregateStatus([
        ...monitorsData.map((monitor) => monitor.currentStatus),
        ...activeReports.map((report) => getIncidentStatus(report.severity)),
        ...activeMaintenances.map(() => "maintenance" as const),
    ]);

    const incidentsByDate = pastIncidents.reduce(
        (acc, incident) => {
            const date = new Date(incident.startedAt).toLocaleDateString(
                "en-US",
                {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                    timeZone: "UTC",
                },
            );

            if (!acc[date]) {
                acc[date] = [];
            }
            acc[date].push(incident);
            return acc;
        },
        {} as Record<string, typeof pastIncidents>,
    );

    return {
        config: prepareStatusPageConfig(pageConfig, routeSlug),
        overallStatus: worstStatus,
        monitorGroups: sortedGroups,
        activeIssues: combinedActive,
        scheduledMaintenances: scheduledMaintenances.map((m) => ({
            ...m,
            detailsLink: buildPath(`/incidents/${m.id}`, routeSlug),
        })),
        pastIncidents: incidentsByDate,
        lastUpdated: new Date().toISOString(),
    };
}
