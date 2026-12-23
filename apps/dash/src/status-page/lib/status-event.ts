import type {
    Incident,
    IncidentActivity,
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

/**
 * Whether the dashboard wrote this line itself, like "Incident resolved by Sam".
 * Older ones were saved as comments, so only the author's name tells them apart
 * from "Incident resolved by rolling back". Without an author (deleted, or an API
 * key) the wording has to do: better to hide a line than to show a name.
 */
export function isDashboardLog(
    { type, message }: { type: string; message: string },
    authorName: string | undefined,
): boolean {
    if (type !== "comment") return type === "event";
    const [, name] =
        message.match(/^Incident (?:created|acknowledged|resolved) by (.+)$/) ??
        [];
    return (
        name !== undefined && (authorName === undefined || name === authorName)
    );
}

/** What people wrote for visitors. */
export function getWrittenUpdates(incident: Incident): IncidentActivity[] {
    return incident.activities.filter(({ type }) => type !== "event");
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

export function formatEventDate(date: Date): string {
    return new Date(date).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
    });
}

export function formatEventDateTime(date: Date): string {
    return new Date(date).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone: "UTC",
        hour12: false,
    });
}
