import { mergeRanges, sumRanges } from "@uptimekit/api/lib/time-ranges";
import {
    formatEventDate,
    formatEventDateTime,
    getEventStatus,
    getIncidentStatus,
} from "@/status-page/lib/status-event";
import { calculateAggregateStatus } from "@/status-page/lib/status-utils";
import { isMaintenanceStatus } from "@/status-page/lib/uptime";
import type {
    Monitor,
    UptimeDay,
    UptimeDayEvent,
} from "@/status-page/themes/types";

/** One incident can hit several monitors; list it once with its whole impact. */
function mergeSharedEvents(events: UptimeDayEvent[]): UptimeDayEvent[] {
    const merged = new Map<string, UptimeDayEvent>();
    for (const event of events) {
        const impactRanges = merged.get(event.id)?.impactRanges ?? [];
        merged.set(event.id, {
            ...event,
            impactRanges: mergeRanges([...impactRanges, ...event.impactRanges]),
        });
    }
    return [...merged.values()].sort((a, b) => a.startMs - b.startMs);
}

function sumImpact(events: UptimeDayEvent[]): number {
    return sumRanges(
        mergeRanges(events.flatMap((event) => event.impactRanges)),
    );
}

export function getGroupHistory(monitors: Monitor[]): UptimeDay[] {
    return (monitors[0]?.history ?? []).map((day, index) => {
        const days = monitors
            .map((monitor) => monitor.history[index])
            .filter((item): item is UptimeDay => item?.date === day.date);

        const events = mergeSharedEvents(
            days.flatMap((item) => item.events ?? []),
        );

        return {
            date: day.date,
            observedUntilMs: day.observedUntilMs,
            status: calculateAggregateStatus(days.map((item) => item.status)),
            uptime: Math.min(...days.map((item) => item.uptime)),
            downtimeMs: sumImpact(
                events.filter((event) => !isMaintenanceStatus(event.status)),
            ),
            maintenanceMs: sumImpact(
                events.filter((event) => isMaintenanceStatus(event.status)),
            ),
            events,
        };
    });
}

export const getSeverityStatus = getEventStatus;
export const getIssueStatus = getIncidentStatus;
export const formatShortDate = formatEventDate;
export const formatDateTime = formatEventDateTime;
