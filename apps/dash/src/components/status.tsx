import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { ReactNode } from "react";
import {
    faCalendar,
    faCircleCheck,
    faCircleXmark,
    faClock,
    faEye,
    faGlobe,
    faMagnifyingGlass,
    faPause,
    faTriangleExclamation,
    faWrench,
} from "@/components/icons";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type Tone = "success" | "warning" | "error" | "info" | "secondary";

interface StatusLook {
    label: string;
    tone: Tone;
    icon: IconDefinition;
}

const wellTones: Record<Tone, string> = {
    success: "bg-success/8 text-success-foreground dark:bg-success/16",
    warning: "bg-warning/8 text-warning-foreground dark:bg-warning/16",
    error: "bg-destructive/8 text-destructive-foreground dark:bg-destructive/16",
    info: "bg-info/8 text-info-foreground dark:bg-info/16",
    secondary: "bg-muted text-muted-foreground",
};

const monitorStatuses: Record<string, StatusLook> = {
    up: { label: "Operational", tone: "success", icon: faCircleCheck },
    degraded: {
        label: "Degraded",
        tone: "warning",
        icon: faTriangleExclamation,
    },
    down: { label: "Down", tone: "error", icon: faCircleXmark },
    maintenance: { label: "Maintenance", tone: "info", icon: faWrench },
    pending: { label: "Pending", tone: "secondary", icon: faClock },
    paused: { label: "Paused", tone: "secondary", icon: faPause },
    external: { label: "External", tone: "secondary", icon: faGlobe },
};

export function getMonitorStatusLook(monitor: {
    status: string;
    active: boolean;
    type: string;
}): StatusLook {
    if (!monitor.active) return monitorStatuses.paused;
    if (monitor.type === "instatus") return monitorStatuses.external;
    return monitorStatuses[monitor.status] ?? monitorStatuses.pending;
}

const severityTones: Record<string, Tone> = {
    minor: "warning",
    major: "error",
    critical: "error",
    maintenance: "info",
};

const incidentStatuses: Record<string, StatusLook> = {
    scheduled: { label: "Scheduled", tone: "info", icon: faCalendar },
    in_progress: { label: "In progress", tone: "info", icon: faWrench },
    completed: { label: "Completed", tone: "secondary", icon: faCircleCheck },
    resolved: { label: "Resolved", tone: "success", icon: faCircleCheck },
    monitoring: { label: "Monitoring", tone: "warning", icon: faEye },
    identified: {
        label: "Identified",
        tone: "warning",
        icon: faMagnifyingGlass,
    },
    investigating: {
        label: "Investigating",
        tone: "error",
        icon: faTriangleExclamation,
    },
};

interface IncidentLike {
    severity: string;
    status: string;
    startedAt: string | Date;
    plannedEndAt?: string | Date | null;
    endedAt?: string | Date | null;
}

/** Maintenance has no status of its own: it follows from its planned times. */
export function getIncidentStatus(
    incident: IncidentLike,
    now = new Date(),
): string {
    if (incident.endedAt) {
        return incident.severity === "maintenance" ? "completed" : "resolved";
    }
    if (incident.severity !== "maintenance") return incident.status;
    if (incident.plannedEndAt && new Date(incident.plannedEndAt) <= now) {
        return "completed";
    }
    return new Date(incident.startedAt) > now ? "scheduled" : "in_progress";
}

/** Also true for maintenance that nobody closed but whose planned end has passed. */
export function isIncidentOver(incident: IncidentLike, now?: Date): boolean {
    return ["resolved", "completed"].includes(getIncidentStatus(incident, now));
}

export function getIncidentStatusLook(incident: IncidentLike): StatusLook {
    return (
        incidentStatuses[getIncidentStatus(incident)] ??
        incidentStatuses.investigating
    );
}

/** For updates written by hand on a status page. */
export function getReportStatusLook(status: string): StatusLook {
    return incidentStatuses[status] ?? incidentStatuses.investigating;
}

/** The round icon at the start of an incident row: red or amber only while it is open. */
export function IncidentWell({ incident }: { incident: IncidentLike }) {
    const look = getIncidentStatusLook(incident);
    const isOpen =
        !isIncidentOver(incident) &&
        getIncidentStatus(incident) !== "scheduled";
    return (
        <StatusWell
            icon={
                isOpen && incident.severity !== "maintenance"
                    ? faTriangleExclamation
                    : look.icon
            }
            tone={
                isOpen
                    ? (severityTones[incident.severity] ?? "error")
                    : look.tone
            }
        />
    );
}

export function StatusWell({
    icon,
    tone = "secondary",
    className,
}: {
    icon: IconDefinition;
    tone?: Tone;
    className?: string;
}) {
    return (
        <span
            className={cn(
                "flex size-9 shrink-0 items-center justify-center rounded-full",
                wellTones[tone],
                className,
            )}
        >
            <FontAwesomeIcon icon={icon} className="size-4.5" />
        </span>
    );
}

export function StatusBadge({ look }: { look: StatusLook }) {
    return (
        <Badge variant={look.tone}>
            <FontAwesomeIcon icon={look.icon} />
            {look.label}
        </Badge>
    );
}

export function SeverityBadge({
    severity,
    ...props
}: { severity: string } & BadgeProps) {
    return (
        <Badge
            variant={severityTones[severity] ?? "secondary"}
            className="capitalize"
            {...props}
        >
            {severity}
        </Badge>
    );
}

/** What a list shows while it has nothing, inside its table or panel. */
export function EmptyList({
    icon,
    title,
    description,
    children,
}: {
    icon: IconDefinition;
    title: string;
    description: string;
    children?: ReactNode;
}) {
    return (
        <div className="flex flex-col items-center gap-1 whitespace-normal px-6 py-14 text-center leading-normal">
            <StatusWell icon={icon} className="mb-3 size-10" />
            <p className="font-medium text-sm">{title}</p>
            <p className="text-muted-foreground text-sm">{description}</p>
            {children && <div className="mt-4">{children}</div>}
        </div>
    );
}
