"use client";

import dynamic from "next/dynamic";
import { type MouseEvent, useState } from "react";
import {
    getViewportTooltipPosition,
    type ViewportTooltipPosition,
} from "@/status-page/components/viewport-tooltip-position";
import {
    type BarSegments,
    buildUptimeSegments,
    calculateBarSegments,
} from "@/status-page/lib/uptime";
import { cn } from "@/status-page/lib/utils";
import type { StatusType, UptimeDay } from "../../types";

// motion only animates the hover tooltip. Loading it here, from a client
// component, keeps it out of the JS every status page theme downloads (themes
// are selected in a server component, where Next can't code-split) and off
// this theme's critical path: the chunk loads after hydration.
const UptimeBarTooltip = dynamic(() => import("./uptime-bar-tooltip"), {
    ssr: false,
});

interface UptimeBarProps {
    days: UptimeDay[];
    className?: string;
    style?: "normal" | "length" | "signal";
    toFixed?: number;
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
    days,
    className,
    style = "normal",
    toFixed = 2,
}: UptimeBarProps) {
    const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
    const [tooltipPosition, setTooltipPosition] =
        useState<ViewportTooltipPosition | null>(null);
    const segments = buildUptimeSegments(days);
    const hoveredDay = hoveredIndex !== null ? days[hoveredIndex] : null;
    const compactGapClassName =
        days.length <= 30
            ? "gap-[3px]"
            : days.length <= 60
              ? "gap-[2px]"
              : "gap-px";
    const handleDayMouseEnter = (
        index: number,
        event: MouseEvent<HTMLDivElement>,
    ) => {
        setHoveredIndex(index);
        setTooltipPosition(getViewportTooltipPosition(event.currentTarget));
    };

    const handleDayMouseLeave = () => {
        setHoveredIndex(null);
        setTooltipPosition(null);
    };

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
                                        "relative h-1.5 rounded-full transition-opacity",
                                        statusColors[segment.status],
                                    )}
                                    style={{
                                        gridColumn: `${segment.start + 1} / span ${segment.length}`,
                                    }}
                                />
                            ))}
                        </div>

                        {/** biome-ignore lint/a11y/noStaticElementInteractions: visual hover target */}
                        <div
                            className="absolute inset-x-0 -top-4 grid h-10 gap-x-[2px]"
                            style={{
                                gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
                            }}
                            onMouseLeave={handleDayMouseLeave}
                        >
                            {days.map((day, index) => (
                                // biome-ignore lint/a11y/noStaticElementInteractions: visual hover target
                                <div
                                    key={day.date}
                                    className="relative h-full"
                                    onMouseEnter={(event) =>
                                        handleDayMouseEnter(index, event)
                                    }
                                >
                                    {hoveredIndex === index ? (
                                        <div className="pointer-events-none absolute inset-x-0 top-4 bottom-0">
                                            <div className="h-1.5 w-full rounded-full bg-black/18 dark:bg-white/20" />
                                        </div>
                                    ) : null}
                                </div>
                            ))}
                        </div>
                    </div>
                </>
            ) : (
                <div className={cn("flex h-10 w-full", compactGapClassName)}>
                    {days.map((day, index) => (
                        // biome-ignore lint/a11y/noStaticElementInteractions: visual hover target
                        <div
                            key={day.date}
                            className="group relative flex-1 first:rounded-l-md last:rounded-r-md"
                            onMouseEnter={(event) =>
                                handleDayMouseEnter(index, event)
                            }
                            onMouseLeave={handleDayMouseLeave}
                        >
                            {style === "length" ? (
                                <div className="h-full w-full rounded-[2px] transition-opacity hover:opacity-80">
                                    <StackedBar
                                        segments={calculateBarSegments(day)}
                                    />
                                </div>
                            ) : (
                                <div
                                    className={cn(
                                        "h-full w-full rounded-[2px] transition-opacity hover:opacity-80",
                                        statusColors[day.status],
                                    )}
                                />
                            )}
                        </div>
                    ))}
                </div>
            )}

            <UptimeBarTooltip
                hoveredDay={hoveredDay}
                tooltipPosition={tooltipPosition}
                style={style}
                toFixed={toFixed}
            />
        </div>
    );
}
