import { mergeRanges, sumRanges } from "@uptimekit/api/lib/time-ranges";
import {
    formatEventDate,
    formatEventDateTime,
    getEventStatus,
    getIncidentStatus,
} from "@/status-page/lib/status-event";
import {
    getDowntimeRanges,
    isMaintenanceStatus,
} from "@/status-page/lib/uptime";
import { calculateAggregateStatus } from "../../../lib/status-utils";
import type { Monitor, UptimeDay } from "../../types";

export function getGroupHistory(monitors: Monitor[]): UptimeDay[] {
    return (monitors[0]?.history ?? []).map((day, index) => {
        const days = monitors
            .map((monitor) => monitor.history[index])
            .filter((item): item is UptimeDay => item?.date === day.date);

        const events = days.flatMap((item) => item.events ?? []);

        return {
            date: day.date,
            observedUntilMs: day.observedUntilMs,
            status: calculateAggregateStatus(days.map((item) => item.status)),
            uptime: Math.min(...days.map((item) => item.uptime)),
            // One incident can hit several monitors; count its time once.
            downtimeMs: sumRanges(
                mergeRanges(
                    days.flatMap((item) =>
                        getDowntimeRanges(item.events ?? []),
                    ),
                ),
            ),
            maintenanceMs: sumRanges(
                mergeRanges(
                    events.filter((event) => isMaintenanceStatus(event.status)),
                ),
            ),
            events: [
                ...new Map(events.map((event) => [event.id, event])).values(),
            ].sort((a, b) => a.startMs - b.startMs),
        };
    });
}

export const getSeverityStatus = getEventStatus;
export const getIssueStatus = getIncidentStatus;
export const formatShortDate = formatEventDate;
export const formatDateTime = formatEventDateTime;
