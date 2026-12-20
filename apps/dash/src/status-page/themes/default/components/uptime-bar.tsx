"use client";

import { UptimeDayTrigger } from "@/status-page/components/uptime-day-trigger";
import {
    type BarSegments,
    buildUptimeSegments,
    calculateBarSegments,
} from "@/status-page/lib/uptime";
import { cn } from "@/status-page/lib/utils";
import type { StatusType, UptimeDay } from "../../types";

interface UptimeBarProps {
    label: string;
    days: UptimeDay[];
    className?: string;
    style?: "normal" | "length" | "signal";
}

const statusColors: Record<StatusType, string> = {
    operational: "bg-status-operational",
    degraded: "bg-status-degraded",
    partial_outage: "bg-status-partial-outage",
    major_outage: "bg-status-major-outage",
    maintenance: "bg-status-maintenance",
    maintenance_scheduled: "bg-status-partial-outage",
    maintenance_completed: "bg-status-operational",
    unknown: "bg-status-unknown/20",
};

// Get color for stacked bar segments
const segmentColors = {
    uptime: "bg-green-500",
    minor: "bg-yellow-500", // degraded
    major: "bg-orange-500", // partial_outage
    critical: "bg-red-500", // major_outage
    maintenance: "bg-blue-500",
    unknown: "bg-neutral-800",
};

function StackedBar({ segments }: { segments: BarSegments }) {
    const { uptime, minor, major, critical, maintenance, unknown } = segments;

    return (
        <div className="flex h-full w-full flex-col overflow-hidden rounded-[1px]">
            {/* Uptime - top portion */}
            {uptime > 0 && (
                <div
                    className={cn(
                        "w-full transition-opacity",
                        segmentColors.uptime,
                    )}
                    style={{ height: `${uptime}%` }}
                />
            )}
            {/* Unknown status - gray */}
            {unknown > 0 && (
                <div
                    className={cn(
                        "w-full transition-opacity",
                        segmentColors.unknown,
                    )}
                    style={{ height: `${unknown}%` }}
                />
            )}
            {/* Minor issues */}
            {minor > 0 && (
                <div
                    className={cn(
                        "w-full transition-opacity",
                        segmentColors.minor,
                    )}
                    style={{ height: `${minor}%` }}
                />
            )}
            {/* Major issues */}
            {major > 0 && (
                <div
                    className={cn(
                        "w-full transition-opacity",
                        segmentColors.major,
                    )}
                    style={{ height: `${major}%` }}
                />
            )}
            {/* Critical issues */}
            {critical > 0 && (
                <div
                    className={cn(
                        "w-full transition-opacity",
                        segmentColors.critical,
                    )}
                    style={{ height: `${critical}%` }}
                />
            )}
            {/* Maintenance */}
            {maintenance > 0 && (
                <div
                    className={cn(
                        "w-full transition-opacity",
                        segmentColors.maintenance,
                    )}
                    style={{ height: `${maintenance}%` }}
                />
            )}
        </div>
    );
}

export function UptimeBar({
    label,
    days,
    className,
    style = "normal",
}: UptimeBarProps) {
    const segments = buildUptimeSegments(days);

    return (
        <div className={cn("relative w-full", className)}>
            {style === "signal" ? (
                <>
                    <div className="mb-3 flex select-none justify-between text-muted-foreground/60 text-xs">
                        <span>{days.length} days ago</span>
                        <div className="mx-4 my-auto hidden h-px flex-1 bg-border/30 sm:block" />
                        <span>Today</span>
                    </div>
                    <div className="relative">
                        <div
                            className="relative grid gap-x-[2px]"
                            style={{
                                gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
                            }}
                        >
                            {segments.map((segment) => (
                                <div
                                    key={`${segment.start}-${segment.status}`}
                                    className={cn(
                                        "relative h-1.5 rounded-full",
                                        statusColors[segment.status],
                                    )}
                                    style={{
                                        gridColumn: `${segment.start + 1} / span ${segment.length}`,
                                    }}
                                />
                            ))}
                        </div>
                        <UptimeDayTrigger
                            label={label}
                            days={days}
                            className="absolute inset-x-0 -top-3 h-8"
                        >
                            {(activeIndex) =>
                                activeIndex === null ? null : (
                                    <div
                                        className="pointer-events-none absolute top-3 h-1.5 rounded-full bg-black/16 dark:bg-white/18"
                                        style={{
                                            left: `${(activeIndex / days.length) * 100}%`,
                                            width: `${100 / days.length}%`,
                                        }}
                                    />
                                )
                            }
                        </UptimeDayTrigger>
                    </div>
                </>
            ) : (
                <UptimeDayTrigger
                    label={label}
                    days={days}
                    className="flex h-8 w-full gap-[3px]"
                >
                    {(activeIndex) =>
                        days.map((day, index) => (
                            <div
                                key={day.date}
                                className={cn(
                                    "h-full flex-1 overflow-hidden rounded-[1px] transition-opacity first:rounded-l-sm last:rounded-r-sm",
                                    style === "normal" &&
                                        statusColors[day.status],
                                    activeIndex !== null &&
                                        activeIndex !== index &&
                                        "opacity-60",
                                )}
                            >
                                {style === "length" ? (
                                    <StackedBar
                                        segments={calculateBarSegments(day)}
                                    />
                                ) : null}
                            </div>
                        ))
                    }
                </UptimeDayTrigger>
            )}
            {style !== "signal" ? (
                <div className="mt-2 flex select-none justify-between text-muted-foreground/60 text-xs">
                    <span>{days.length} days ago</span>
                    <div className="mx-4 my-auto hidden h-px flex-1 bg-border/30 sm:block" />
                    <span>Today</span>
                </div>
            ) : null}
        </div>
    );
}
