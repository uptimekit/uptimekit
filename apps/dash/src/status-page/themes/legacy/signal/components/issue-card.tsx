import { faChevronDown, faChevronUp } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import Link from "next/link";
import { isIncidentOver } from "@/status-page/lib/status-event";
import { cn } from "@/status-page/lib/utils";
import type { Incident } from "@/status-page/themes/types";
import { StatusBadge, StatusDot } from "./status-indicator";
import { formatDateTime, formatShortDate, getIssueStatus } from "./utils";

interface IssueCardBaseProps {
    incident: Incident;
    className?: string;
}

type IssueCardProps = IssueCardBaseProps &
    (
        | { mode: "link"; href: string }
        | { mode: "expanded"; href?: string }
        | { mode: "accordion"; expanded: boolean; onToggle: () => void }
    );

export function IssueCard({ incident, className, ...display }: IssueCardProps) {
    const status = getIssueStatus(incident);
    const isExpanded =
        display.mode === "expanded" ||
        (display.mode === "accordion" && display.expanded);
    const href = display.mode === "accordion" ? undefined : display.href;

    return (
        <div
            className={cn(
                "signal-panel overflow-hidden rounded-2xl border border-border",
                className,
            )}
        >
            <div className="flex items-start justify-between gap-4 px-4 py-4 sm:px-5">
                <div className="min-w-0 flex-1">
                    <div className="mb-2 flex items-start gap-3">
                        <StatusDot status={status} className="mt-1 shrink-0" />
                        <div className="min-w-0">
                            <h3 className="font-medium text-[15px] text-foreground leading-6 sm:text-[16px]">
                                {incident.title}
                            </h3>
                            <p className="mt-1 text-[12px] text-muted-foreground">
                                {formatShortDate(incident.startedAt)}
                                {isIncidentOver(incident) ? " • Resolved" : ""}
                            </p>
                        </div>
                    </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                    <StatusBadge
                        status={status}
                        className="hidden sm:inline-flex"
                    />
                    {href ? (
                        <Link
                            href={href as any}
                            aria-label={`View details for ${incident.title}`}
                            className="signal-button inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-transform duration-150 hover:-translate-y-px hover:text-foreground"
                        >
                            <FontAwesomeIcon
                                icon={faChevronDown}
                                className="h-4 w-4 -rotate-90"
                            />
                        </Link>
                    ) : display.mode === "accordion" ? (
                        <button
                            type="button"
                            aria-label={
                                display.expanded
                                    ? "Collapse incident"
                                    : "Expand incident"
                            }
                            onClick={display.onToggle}
                            className="signal-button inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-transform duration-150 hover:-translate-y-px hover:text-foreground"
                        >
                            {display.expanded ? (
                                <FontAwesomeIcon
                                    icon={faChevronUp}
                                    className="h-4 w-4"
                                />
                            ) : (
                                <FontAwesomeIcon
                                    icon={faChevronDown}
                                    className="h-4 w-4"
                                />
                            )}
                        </button>
                    ) : null}
                </div>
            </div>

            {isExpanded ? (
                <div className="border-border/80 border-t px-4 py-4 sm:px-5 sm:py-5">
                    {incident.monitors.length > 0 ? (
                        <div className="mb-5 space-y-3">
                            <div className="font-medium text-[11px] text-muted-foreground uppercase">
                                Affected services
                            </div>
                            <div className="flex flex-wrap gap-2">
                                {incident.monitors.map((item) => (
                                    <span
                                        key={item.monitor.id}
                                        className="rounded-full border border-border bg-muted px-3 py-1 text-[12px] text-foreground"
                                    >
                                        {item.monitor.name}
                                    </span>
                                ))}
                            </div>
                        </div>
                    ) : null}

                    {incident.activities.length > 0 ? (
                        <div className="space-y-4">
                            <div className="font-medium text-[11px] text-muted-foreground uppercase">
                                Timeline
                            </div>
                            <div className="space-y-4">
                                {incident.activities.map((activity, index) => (
                                    <div
                                        key={activity.id}
                                        className="relative pl-6"
                                    >
                                        {index !==
                                        incident.activities.length - 1 ? (
                                            <div className="absolute top-4 left-[7px] h-[calc(100%+0.75rem)] w-px bg-border" />
                                        ) : null}
                                        <div className="absolute top-1.5 left-0 h-3.5 w-3.5 rounded-full border border-background bg-muted-foreground/35" />
                                        <div className="space-y-1">
                                            <div className="text-[12px] text-muted-foreground">
                                                {formatDateTime(
                                                    activity.createdAt,
                                                )}{" "}
                                                UTC
                                            </div>
                                            <p className="text-[14px] text-foreground leading-6">
                                                {activity.message}
                                            </p>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}
