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
    const monitors = monitorGroups.flatMap((group) => group.monitors);
    const operational = monitors.filter(
        (monitor) => monitor.currentStatus === "operational",
    ).length;
    const working =
        monitors.length === 0
            ? ""
            : operational === monitors.length
              ? `All ${monitors.length} services are operational.`
              : `${operational} of ${monitors.length} services are operational.`;

    // Services checked by an outside provider can be down without an incident
    // here. Then planned work or a smaller incident must not take the headline.
    const sorted = sortByImpact(activeIssues);
    const isWorst =
        sorted.length > 0 &&
        (severityRank[getIncidentStatus(sorted[0])] ?? 0) >=
            (severityRank[overallStatus] ?? 0);
    const incident = isWorst ? sorted[0] : undefined;
    const others = isWorst ? sorted.slice(1) : sorted;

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

    if (overallStatus === "operational") {
        return {
            status: overallStatus,
            title: "Everything is working",
            detail: working,
            others,
        };
    }
    if (overallStatus === "unknown") {
        // One service without data says nothing about the others.
        return operational > 0
            ? {
                  status: "operational",
                  title: "No known problems",
                  detail: working,
                  others,
              }
            : {
                  status: overallStatus,
                  title: "Waiting for the first checks",
                  detail: working,
                  others,
              };
    }

    const troubled = monitors
        .filter((monitor) => monitor.currentStatus === overallStatus)
        .map((monitor) => monitor.name);
    return {
        status: overallStatus,
        title: troubled.length
            ? `${joinNames(troubled)} ${troubled.length > 1 ? "have" : "has"} a problem`
            : "Some services have a problem",
        detail: working,
        others,
    };
}

export const incidentStages = [
    "investigating",
    "identified",
    "monitoring",
    "resolved",
];

/** How far an incident has come, or -1 for maintenance and unknown stages. */
export function getStage(incident: Incident): number {
    if (incident.severity === "maintenance") return -1;
    return isIncidentOver(incident)
        ? incidentStages.length - 1
        : incidentStages.indexOf(incident.status);
}
