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
    maintenance_scheduled: "bg-status-maintenance",
    maintenance_completed: "bg-status-operational",
    unknown: "bg-status-unknown",
};

const segmentColors = {
    uptime: "bg-green-500",
    minor: "bg-yellow-500",
    major: "bg-orange-500",
    critical: "bg-red-500",
    maintenance: "bg-blue-500",
    unknown: "bg-neutral-800",
};

export function UptimePreview({ days }: { days: UptimeDay[] }) {
    const previewDays = days.slice(-14);
    const segments = buildUptimeSegments(previewDays);

    return (
        <div
            className="hidden h-1.5 w-28 grid-cols-[repeat(14,minmax(0,1fr))] gap-x-[3px] min-[400px]:grid"
            aria-hidden="true"
        >
            {segments.map((segment) => (
                <div
                    key={`${segment.start}-${segment.status}`}
                    className={cn(
                        "h-1.5 rounded-full",
                        statusColors[segment.status],
                    )}
                    style={{
                        gridColumn: `${segment.start + 1} / span ${segment.length}`,
                    }}
                />
            ))}
        </div>
    );
}

function StackedBar({ segments }: { segments: BarSegments }) {
    const { uptime, minor, major, critical, maintenance, unknown } = segments;

    return (
        <div className="flex h-full w-full flex-col overflow-hidden rounded-[2px]">
            {uptime > 0 && (
                <div
                    className={cn(
                        "w-full transition-opacity",
                        segmentColors.uptime,
                    )}
                    style={{ height: `${uptime}%` }}
                />
            )}
            {unknown > 0 && (
                <div
                    className={cn(
                        "w-full transition-opacity",
                        segmentColors.unknown,
                    )}
                    style={{ height: `${unknown}%` }}
                />
            )}
            {minor > 0 && (
                <div
                    className={cn(
                        "w-full transition-opacity",
                        segmentColors.minor,
                    )}
                    style={{ height: `${minor}%` }}
                />
            )}
            {major > 0 && (
                <div
                    className={cn(
                        "w-full transition-opacity",
                        segmentColors.major,
                    )}
                    style={{ height: `${major}%` }}
                />
            )}
            {critical > 0 && (
                <div
                    className={cn(
                        "w-full transition-opacity",
                        segmentColors.critical,
                    )}
                    style={{ height: `${critical}%` }}
                />
            )}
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
    const compactGapClassName =
        days.length <= 30
            ? "gap-[3px]"
            : days.length <= 60
              ? "gap-[2px]"
              : "gap-px";

    return (
        <div className={cn("relative", className)}>
            {style === "signal" ? (
                <>
                    <div className="mb-3 flex items-center justify-between px-0.5 text-muted-foreground text-sm leading-[1.2] min-[600px]:text-base">
                        <span className="font-medium">
                            {days.length} days ago
                        </span>
                        <span className="font-[450]">Today</span>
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
                            className="absolute inset-x-0 -top-4 h-10"
                        >
                            {(activeIndex) =>
                                activeIndex === null ? null : (
                                    <div
                                        className="pointer-events-none absolute top-4 h-1.5 rounded-full bg-black/18 dark:bg-white/20"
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
                    className={cn("flex h-10 w-full", compactGapClassName)}
                >
                    {(activeIndex) =>
                        days.map((day, index) => (
                            <div
                                key={day.date}
                                className={cn(
                                    "h-full flex-1 overflow-hidden rounded-[2px] transition-opacity first:rounded-l-md last:rounded-r-md",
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
        </div>
    );
}
