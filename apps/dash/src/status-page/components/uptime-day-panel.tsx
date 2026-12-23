"use client";

import { faChevronRight } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { clampRange } from "@uptimekit/api/lib/time-ranges";
import { type PointerEvent, type ReactNode, useState } from "react";
import { formatEventDate } from "@/status-page/lib/status-event";
import {
    formatClockTime,
    formatDuration,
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

function Fact({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="min-w-0 rounded-lg bg-foreground/5 px-3 py-2.5">
            <dt className="text-muted-foreground text-xs">{label}</dt>
            <dd className="mt-0.5 flex items-center gap-1.5 truncate font-medium tabular-nums">
                {children}
            </dd>
        </div>
    );
}

function DayFacts({ day }: { day: UptimeDay }) {
    const { downtimeMs = 0, status } = day;
    const hasData = status !== "unknown";

    return (
        <dl className="grid @lg:grid-cols-4 grid-cols-2 gap-2">
            <Fact label="Date">{formatEventDate(new Date(day.date))}</Fact>
            <Fact label="Downtime">
                {downtimeMs > 0 ? formatDuration(downtimeMs) : "None"}
            </Fact>
            <Fact label="Uptime">
                {hasData ? `${day.uptime.toFixed(2)}%` : "No data"}
            </Fact>
            <Fact label="Status">
                <StatusIcon status={status} />
                <span className="truncate">{statusConfig[status].label}</span>
            </Fact>
        </dl>
    );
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
                "group flex items-center gap-3 rounded-md py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring",
                isHighlighted && "bg-foreground/5",
            )}
        >
            <span className="sr-only">{statusConfig[event.status].label}</span>
            <span className="flex min-w-0 flex-1 flex-wrap justify-between gap-x-4">
                <span className="min-w-0 truncate font-medium underline-offset-4 group-hover:underline">
                    {event.title}
                </span>
                <span className="text-muted-foreground text-xs tabular-nums leading-5">
                    {formatClockTime(event.startMs)}
                    {event.ongoing ? " UTC" : ""} – {end}
                </span>
            </span>
            <FontAwesomeIcon
                icon={faChevronRight}
                className="size-2.5 shrink-0 text-[10px] text-muted-foreground"
            />
        </a>
    );
}

export function UptimeDayPanel({ day }: { day: UptimeDay }) {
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
        <div className="@container text-sm">
            <DayFacts day={day} />
            {events.length > 0 ? (
                <>
                    <div className="-mx-2 mt-2 max-h-40 overflow-y-auto px-2 py-0.5">
                        {events.map((event) => (
                            <EventRow
                                key={event.id}
                                event={event}
                                isHighlighted={event === highlighted}
                            />
                        ))}
                    </div>
                    {/* The padding is the scrub target and the room for the time label. */}
                    <div
                        className="relative cursor-crosshair touch-pan-y pt-1.5 pb-4"
                        aria-hidden="true"
                        onPointerDown={handleScrub}
                        onPointerMove={handleScrub}
                        onPointerLeave={() => setCursorMs(null)}
                    >
                        <div className="relative h-2 overflow-hidden rounded-full bg-status-unknown/25">
                            <div
                                className="absolute inset-y-0 left-0 bg-status-operational"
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
                                className="pointer-events-none absolute inset-y-0 w-0.5 bg-muted-foreground"
                                style={{ left: `${toPercent(cursorMs)}%` }}
                            >
                                <span
                                    className={cn(
                                        "absolute bottom-0 whitespace-nowrap text-xs tabular-nums leading-4",
                                        toPercent(cursorMs) >
                                            LABEL_FLIP_RATIO * 100
                                            ? "right-2"
                                            : "left-2",
                                    )}
                                >
                                    {formatClockTime(cursorMs)} UTC
                                </span>
                            </div>
                        )}
                    </div>
                </>
            ) : null}
        </div>
    );
}
