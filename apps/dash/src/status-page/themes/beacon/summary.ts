import {
    getIncidentStatus,
    isIncidentOver,
} from "@/status-page/lib/status-event";
import { isMaintenanceStatus } from "@/status-page/lib/uptime";
import type {
    Incident,
    StatusPageData,
    StatusType,
} from "@/status-page/themes/types";

const severityRank: Partial<Record<StatusType, number>> = {
    major_outage: 3,
    partial_outage: 2,
    degraded: 1,
};

/** Worst first, then newest, so planned work never hides a real incident. */
export function sortByImpact(incidents: Incident[]): Incident[] {
    const rank = (incident: Incident) =>
        severityRank[getIncidentStatus(incident)] ?? 0;

    return [...incidents].sort(
        (a, b) =>
            rank(b) - rank(a) ||
            new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
    );
}

const MAX_NAMES = 3;

export function joinNames(names: string[]): string {
    const hidden = names.length - MAX_NAMES;
    const shown =
        hidden > 0 ? [...names.slice(0, MAX_NAMES), `${hidden} more`] : names;
    if (shown.length < 2) return shown.join("");
    return `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
}

export function getAffectedNames(incident: Incident): string[] {
    return incident.monitors.map(({ monitor }) => monitor.name);
}

export interface PageSummary {
    status: StatusType;
    title: string;
    detail: string;
    incident?: Incident;
    others: Incident[];
}

export function summarizePage({
    activeIssues,
    monitorGroups,
    overallStatus,
}: Pick<
    StatusPageData,
    "activeIssues" | "monitorGroups" | "overallStatus"
>): PageSummary {
    const [incident, ...others] = sortByImpact(activeIssues);
    const monitors = monitorGroups.flatMap((group) => group.monitors);
    const troubled = monitors.filter(
        (monitor) => monitor.currentStatus !== "operational",
    );
    const working =
        monitors.length === 0
            ? ""
            : troubled.length === 0
              ? `All ${monitors.length} services are operational.`
              : `${monitors.length - troubled.length} of ${monitors.length} services are operational.`;

    if (incident) {
        const names = getAffectedNames(incident);
        const status = getIncidentStatus(incident);
        const verb = isMaintenanceStatus(status)
            ? "being worked on"
            : "affected";
        const affected = names.length
            ? `${joinNames(names)} ${names.length > 1 ? "are" : "is"} ${verb}.`
            : "";
        return {
            status,
            title: incident.title,
            detail: [affected, working].filter(Boolean).join(" "),
            incident,
            others,
        };
    }

    // Services checked by an outside provider can be down without an incident here.
    const title =
        overallStatus === "operational"
            ? "Everything is working"
            : overallStatus === "unknown"
              ? "Waiting for the first checks"
              : `${joinNames(troubled.map((monitor) => monitor.name))} ${troubled.length > 1 ? "have" : "has"} a problem`;

    return { status: overallStatus, title, detail: working, others };
}

export const incidentStages = [
    "investigating",
    "identified",
    "monitoring",
    "resolved",
];

/** How far an incident has come, or -1 for maintenance and unknown stages. */
export function getStage(incident: Incident): number {
    return isIncidentOver(incident)
        ? incidentStages.length - 1
        : incidentStages.indexOf(incident.status);
}
