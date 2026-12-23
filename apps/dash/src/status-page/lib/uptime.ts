import {
    clampRange,
    subtractRanges,
    sumRanges,
    type TimeRange,
} from "@uptimekit/api/lib/time-ranges";
import type { StatusType, UptimeDay } from "@/status-page/themes/types";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface UptimeSegment {
    start: number;
    length: number;
    status: StatusType;
}

export interface BarSegments {
    uptime: number;
    minor: number;
    major: number;
    critical: number;
    maintenance: number;
    unknown: number;
}

export function formatDuration(ms: number): string {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);

    if (hours > 0) {
        const remainingMinutes = minutes % 60;
        return remainingMinutes > 0
            ? `${hours}h ${remainingMinutes}m`
            : `${hours}h`;
    }
    if (minutes > 0) {
        return `${minutes}m`;
    }
    return `${seconds}s`;
}

export function getDayWindow(date: string): TimeRange {
    const startMs = new Date(date).setUTCHours(0, 0, 0, 0);
    return { startMs, endMs: startMs + DAY_MS };
}

// Hours still to come are not uptime, so today only counts up to now.
export function getMonitoredMs(
    dayWindow: TimeRange,
    nowMs: number,
    maintenanceRanges: TimeRange[] = [],
): number {
    const observed = clampRange(
        { startMs: dayWindow.startMs, endMs: nowMs },
        dayWindow,
    );
    return observed
        ? sumRanges(subtractRanges([observed], maintenanceRanges))
        : 0;
}

export function getAverageUptime(days: UptimeDay[]): number {
    let monitoredMs = 0;
    let uptimeMs = 0;
    for (const day of days) {
        const dayMs = day.monitoredMs ?? DAY_MS;
        monitoredMs += dayMs;
        uptimeMs += (dayMs * day.uptime) / 100;
    }
    return monitoredMs > 0 ? (uptimeMs / monitoredMs) * 100 : 100;
}

export function formatClockTime(ms: number): string {
    return new Date(ms).toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
        timeZone: "UTC",
    });
}

export function formatTooltipDate(dateString: string): string {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(dateString)
        ? new Date(`${dateString}T00:00:00Z`)
        : new Date(dateString);

    return date.toLocaleDateString("en-US", {
        weekday: "long",
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
    });
}

export function parseDuration(duration: string | undefined): number {
    if (!duration) return 0;

    const clean = duration.replace(/down/gi, "").trim();
    if (!clean) return 0;

    const hours = clean.match(/(\d+)\s*h/i)?.[1];
    const minutes = clean.match(/(\d+)\s*m/i)?.[1];
    const seconds = clean.match(/(\d+)\s*s/i)?.[1];

    return (
        (hours ? Number.parseInt(hours, 10) * 60 * 60 * 1000 : 0) +
        (minutes ? Number.parseInt(minutes, 10) * 60 * 1000 : 0) +
        (seconds ? Number.parseInt(seconds, 10) * 1000 : 0)
    );
}

export function isMaintenanceStatus(status: StatusType): boolean {
    return status === "maintenance" || status === "maintenance_scheduled";
}

export function buildUptimeSegments(days: UptimeDay[]): UptimeSegment[] {
    if (days.length === 0) return [];

    const segments: UptimeSegment[] = [];
    let start = 0;
    let currentStatus = days[0].status;

    for (let index = 1; index <= days.length; index += 1) {
        const nextStatus = days[index]?.status;
        if (index === days.length || nextStatus !== currentStatus) {
            segments.push({
                start,
                length: index - start,
                status: currentStatus,
            });
            start = index;
            if (nextStatus) currentStatus = nextStatus;
        }
    }

    return segments;
}

export function calculateBarSegments(day: UptimeDay): BarSegments {
    const segments: BarSegments = {
        uptime: 100,
        minor: 0,
        major: 0,
        critical: 0,
        maintenance: 0,
        unknown: 0,
    };

    if (day.status === "unknown") {
        segments.unknown = 100;
        segments.uptime = 0;
        return segments;
    }

    // Like the day's uptime, today's bar only covers the hours that have passed.
    const observedMs =
        day.observedUntilMs === undefined
            ? DAY_MS
            : Math.max(1, day.observedUntilMs - getDayWindow(day.date).startMs);
    const eventMs = !isMaintenanceStatus(day.status)
        ? (day.downtimeMs ?? parseDuration(day.duration))
        : day.monitoredMs !== undefined
          ? observedMs - day.monitoredMs
          : (day.maintenanceMs ?? parseDuration(day.duration));
    const eventPercent = Math.min(100, (eventMs / observedMs) * 100);
    segments.uptime = Math.max(0, 100 - eventPercent);

    switch (day.status) {
        case "degraded":
            segments.minor = eventPercent;
            break;
        case "partial_outage":
            segments.major = eventPercent;
            break;
        case "major_outage":
            segments.critical = eventPercent;
            break;
        case "maintenance":
        case "maintenance_scheduled":
            segments.maintenance = eventPercent;
            break;
    }

    return segments;
}

interface DayEvent {
    id: string;
    startedAt: Date | string;
}

// The event that started last, whether it is an outage or a maintenance.
export function getNewestEvent<T extends DayEvent>(events: T[]): T | undefined {
    let newest: T | undefined;
    for (const event of events) {
        if (!newest || new Date(event.startedAt) > new Date(newest.startedAt)) {
            newest = event;
        }
    }
    return newest;
}
