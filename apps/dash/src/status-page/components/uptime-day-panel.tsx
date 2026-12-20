"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { clampRange } from "@uptimekit/api/lib/time-ranges";
import { type PointerEvent, useState } from "react";
import {
    formatClockTime,
    formatDuration,
    formatLongDate,
    getDayWindow,
} from "@/status-page/lib/uptime";
import { cn } from "@/status-page/lib/utils";
import { statusConfig } from "@/status-page/themes/status-config";
import type {
    StatusType,
    UptimeDay,
    UptimeDayEvent,
} from "@/status-page/themes/types";

// Later entries draw on top. Incidents go over maintenance because their ranges
// already leave out maintenance on the same monitor.
const LAYER_ORDER: StatusType[] = [
    "maintenance",
    "degraded",
    "partial_outage",
    "major_outage",
];

// Past this point the time label would run off the right edge.
const LABEL_FLIP_RATIO = 0.75;

function StatusIcon({ status }: { status: StatusType }) {
    return (
        <FontAwesomeIcon
            icon={statusConfig[status].icon}
            className={cn("h-4 w-4 shrink-0", statusConfig[status].color)}
        />
    );
}

function getEmptyDayLabel(status: StatusType): string {
    if (status === "operational") return "No downtime reported";
    if (status === "unknown") return "No data for this day";
    return statusConfig[status].label;
}

export function getDaySummary(day: UptimeDay): string {
    const { downtimeMs = 0, maintenanceMs = 0, events = [] } = day;
    if (events.length === 0) return getEmptyDayLabel(day.status);

    const parts = [
        downtimeMs > 0
            ? `${formatDuration(downtimeMs)} affected`
            : "No downtime",
    ];
    if (maintenanceMs > 0) {
        parts.push(`${formatDuration(maintenanceMs)} maintenance`);
    }
    return parts.join(" · ");
}

function EventRow({
    event,
    isHighlighted,
}: {
    event: UptimeDayEvent;
    isHighlighted: boolean;
}) {
    const end = event.ongoing
        ? "ongoing"
        : `${formatClockTime(event.endMs)} UTC`;

    return (
        <a
            href={event.link}
            className={cn(
                "flex items-start gap-2 rounded-md px-2 py-1.5 outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring",
                isHighlighted && "bg-foreground/10",
            )}
        >
            <span className="flex h-5 items-center">
                <StatusIcon status={event.status} />
                <span className="sr-only">
                    {statusConfig[event.status].label}
                </span>
            </span>
            <span className="flex min-w-0 flex-1 flex-wrap justify-between gap-x-4">
                <span className="min-w-0 truncate">{event.title}</span>
                <span className="text-muted-foreground text-xs tabular-nums leading-5">
                    {formatClockTime(event.startMs)}
                    {event.ongoing ? " UTC" : ""} – {end} ·{" "}
                    {formatDuration(event.endMs - event.startMs)}
                </span>
            </span>
        </a>
    );
}

export function UptimeDayPanel({
    day,
    totalDays,
}: {
    day: UptimeDay;
    totalDays: number;
}) {
    const [cursorMs, setCursorMs] = useState<number | null>(null);
    const { startMs, endMs } = getDayWindow(day.date);
    const toPercent = (ms: number) =>
        ((ms - startMs) / (endMs - startMs)) * 100;

    const events = day.events ?? [];
    const observed = { startMs, endMs: day.observedUntilMs ?? endMs };
    const layers = [...events]
        .sort(
            (a, b) =>
                LAYER_ORDER.indexOf(a.status) - LAYER_ORDER.indexOf(b.status),
        )
        .flatMap((event) =>
            event.impactRanges.flatMap((range) => {
                const visible = clampRange(range, observed);
                return visible ? [{ event, ...visible }] : [];
            }),
        );
    const highlighted =
        cursorMs === null
            ? undefined
            : layers.findLast(
                  (layer) =>
                      cursorMs >= layer.startMs && cursorMs < layer.endMs,
              )?.event;
    const baseStatus = events.length > 0 ? "operational" : day.status;

    const handleScrub = (event: PointerEvent<HTMLDivElement>) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const ratio = (event.clientX - rect.left) / rect.width;
        setCursorMs(
            Math.min(
                endMs - 1,
                startMs + Math.max(0, ratio) * (endMs - startMs),
            ),
        );
    };

    return (
        <div className="flex min-h-36 flex-col text-sm">
            <div className="flex items-center justify-between gap-2 text-muted-foreground text-xs">
                <span className="hidden flex-1 min-[480px]:block">
                    {totalDays} days ago
                </span>
                <span className="flex-1 text-center font-medium text-popover-foreground tabular-nums">
                    {formatLongDate(day.date)}
                </span>
                <span className="hidden flex-1 text-right min-[480px]:block">
                    Today
                </span>
            </div>

            <div className="flex flex-1 flex-col justify-center pt-4">
                {events.length > 0 ? (
                    <>
                        <div className="mb-2 text-center font-medium">
                            {getDaySummary(day)}
                        </div>
                        <div className="-mx-2 max-h-40 overflow-y-auto p-0.5">
                            {events.map((event) => (
                                <EventRow
                                    key={event.id}
                                    event={event}
                                    isHighlighted={event === highlighted}
                                />
                            ))}
                        </div>
                    </>
                ) : (
                    <div className="flex items-center justify-center gap-2 font-medium">
                        <StatusIcon status={day.status} />
                        {getDaySummary(day)}
                    </div>
                )}
            </div>

            {/* The padding is the scrub target and the room for the time label. */}
            <div
                className="relative cursor-crosshair touch-pan-y pt-8 pb-1"
                aria-hidden="true"
                onPointerDown={handleScrub}
                onPointerMove={handleScrub}
                onPointerLeave={() => setCursorMs(null)}
            >
                <div className="relative h-2 overflow-hidden rounded-full bg-status-unknown/25">
                    <div
                        className={cn(
                            "absolute inset-y-0 left-0",
                            statusConfig[baseStatus].bgColor,
                        )}
                        style={{
                            width: `${toPercent(observed.endMs)}%`,
                        }}
                    />
                    {layers.map(({ event, ...range }) => (
                        <div
                            key={`${event.id}-${range.startMs}`}
                            className={cn(
                                "absolute inset-y-0 min-w-[3px]",
                                statusConfig[event.status].bgColor,
                            )}
                            style={{
                                left: `${toPercent(range.startMs)}%`,
                                width: `${toPercent(range.endMs) - toPercent(range.startMs)}%`,
                            }}
                        />
                    ))}
                </div>
                {cursorMs === null ? null : (
                    <div
                        className="pointer-events-none absolute top-2 bottom-0 w-0.5 bg-muted-foreground"
                        style={{ left: `${toPercent(cursorMs)}%` }}
                    >
                        <span
                            className={cn(
                                "absolute top-0 whitespace-nowrap text-xs tabular-nums",
                                toPercent(cursorMs) > LABEL_FLIP_RATIO * 100
                                    ? "right-2"
                                    : "left-2",
                            )}
                        >
                            {formatClockTime(cursorMs)} UTC
                        </span>
                    </div>
                )}
            </div>
        </div>
    );
}
