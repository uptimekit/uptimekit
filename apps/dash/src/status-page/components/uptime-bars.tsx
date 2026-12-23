"use client";

import {
    type BarSegments,
    buildUptimeSegments,
    calculateBarSegments,
} from "@/status-page/lib/uptime";
import { cn } from "@/status-page/lib/utils";
import type { StatusType, UptimeDay } from "@/status-page/themes/types";
import { UptimeDayTrigger } from "./uptime-day-trigger";

const statusColors: Record<StatusType, string> = {
    operational: "bg-status-operational",
    degraded: "bg-status-degraded",
    partial_outage: "bg-status-partial-outage",
    major_outage: "bg-status-major-outage",
    maintenance: "bg-status-maintenance",
    maintenance_scheduled: "bg-status-maintenance",
    maintenance_completed: "bg-status-operational",
    unknown: "bg-status-unknown/20",
};

// From top to bottom.
const stackedSegments: [keyof BarSegments, string][] = [
    ["uptime", "bg-green-500"],
    ["unknown", "bg-status-unknown/20"],
    ["minor", "bg-yellow-500"],
    ["major", "bg-orange-500"],
    ["critical", "bg-red-500"],
    ["maintenance", "bg-blue-500"],
];

// How much the days around the pointer grow, by distance from it.
const swell = ["scale-y-140", "scale-y-125", "scale-y-110"];

function StackedDay({ day }: { day: UptimeDay }) {
    const segments = calculateBarSegments(day);

    return stackedSegments.map(([name, color]) =>
        segments[name] > 0 ? (
            <div
                key={name}
                // A 20 minute outage is under half a pixel tall, so it gets a minimum.
                className={cn(
                    "w-full",
                    name !== "uptime" && "min-h-[3px] shrink-0",
                    color,
                )}
                style={{ height: `${segments[name]}%` }}
            />
        ) : null,
    );
}

function SignalLine({ label, days }: { label: string; days: UptimeDay[] }) {
    return (
        <div className="relative">
            <div
                className="grid gap-x-[2px]"
                style={{
                    gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
                }}
            >
                {buildUptimeSegments(days).map((segment) => (
                    <div
                        key={segment.start}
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
            <UptimeDayTrigger
                label={label}
                days={days}
                className="absolute inset-x-0 -top-3 h-7.5"
            >
                {(activeIndex) =>
                    activeIndex === null ? null : (
                        <div
                            className={cn(
                                "pointer-events-none absolute top-1.5 h-4.5 min-w-2 -translate-x-1/2 rounded-full",
                                statusColors[days[activeIndex].status],
                            )}
                            style={{
                                left: `${((activeIndex + 0.5) / days.length) * 100}%`,
                                width: `${100 / days.length}%`,
                            }}
                        />
                    )
                }
            </UptimeDayTrigger>
        </div>
    );
}

/** One monitor's daily history. Every theme draws its bars with this. */
export function UptimeBars({
    label,
    days,
    style = "normal",
    className = "h-8 gap-[3px]",
    dayClassName = "rounded-[1px] first:rounded-l-sm last:rounded-r-sm",
}: {
    label: string;
    days: UptimeDay[];
    style?: "normal" | "length" | "signal";
    className?: string;
    dayClassName?: string;
}) {
    if (style === "signal") return <SignalLine label={label} days={days} />;

    return (
        <UptimeDayTrigger
            label={label}
            days={days}
            className={cn("flex w-full", className)}
        >
            {(activeIndex) =>
                days.map((day, index) => (
                    <div
                        key={day.date}
                        className={cn(
                            "flex h-full min-w-0 flex-1 flex-col overflow-hidden transition-transform duration-100 ease-out motion-reduce:transition-none",
                            dayClassName,
                            style === "normal" && statusColors[day.status],
                            activeIndex !== null &&
                                swell[Math.abs(index - activeIndex)],
                        )}
                    >
                        {style === "length" ? <StackedDay day={day} /> : null}
                    </div>
                ))
            }
        </UptimeDayTrigger>
    );
}
