import type {
    Incident,
    Maintenance,
    StatusType,
} from "@/status-page/themes/types";

export function getEventStatus(severity: string, status?: string): StatusType {
    switch (severity) {
        case "critical":
            return "major_outage";
        case "major":
            return "partial_outage";
        case "minor":
        case "degraded":
            return "degraded";
        case "maintenance":
            if (status === "scheduled") return "maintenance_scheduled";
            if (status === "completed") return "maintenance_completed";
            return "maintenance";
        default:
            return "major_outage";
    }
}

export function getIncidentStatus(incident: Incident): StatusType {
    return getEventStatus(incident.severity, incident.status);
}

// Maintenance endedAt holds the planned end, so it is set before the window even starts.
export function isIncidentOver(incident: Incident): boolean {
    if (incident.severity === "maintenance") {
        return incident.status === "completed";
    }
    return incident.endedAt !== null;
}

export function maintenanceToIncident(maintenance: Maintenance): Incident {
    return {
        id: maintenance.id,
        title: maintenance.title,
        description: maintenance.description,
        status: maintenance.status,
        severity: "maintenance",
        startedAt: maintenance.startAt,
        endedAt: maintenance.endAt,
        monitors: maintenance.monitors,
        activities: [],
        detailsLink: maintenance.detailsLink,
    };
}

// toLocaleString builds a new formatter per call, which is measurable when a
// status page renders hundreds of dates; a shared formatter gives identical output.
const eventDateFormat = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
});

const eventDateTimeFormat = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
    hour12: false,
});

/**
 * Formats with a shared formatter. Unlike `toLocaleString`, `format` throws on
 * an invalid date, so this keeps the old "Invalid Date" output instead of
 * failing the whole page render over one malformed timestamp.
 */
export function formatWithSharedFormat(
    format: Intl.DateTimeFormat,
    value: Date | string | number,
): string {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "Invalid Date" : format.format(date);
}

export function formatEventDate(date: Date): string {
    return formatWithSharedFormat(eventDateFormat, date);
}

export function formatEventDateTime(date: Date): string {
    return formatWithSharedFormat(eventDateTimeFormat, date);
}
