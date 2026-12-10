"use client";

import { AnimatePresence, domAnimation, LazyMotion, m } from "motion/react";
import { ViewportTooltip } from "@/status-page/components/viewport-tooltip";
import type { ViewportTooltipPosition } from "@/status-page/components/viewport-tooltip-position";
import {
    calculateBarSegments,
    formatDowntime,
    formatMaintenanceDuration,
    isMaintenanceStatus,
} from "@/status-page/lib/uptime";
import { cn } from "@/status-page/lib/utils";
import { statusConfig } from "../../status-config";
import type { UptimeDay } from "../../types";

export interface UptimeBarTooltipProps {
    hoveredDay: UptimeDay | null;
    tooltipPosition: ViewportTooltipPosition | null;
    style: "normal" | "length" | "signal";
    toFixed: number;
}

export default function UptimeBarTooltip({
    hoveredDay,
    tooltipPosition,
    style,
    toFixed,
}: UptimeBarTooltipProps) {
    const hoveredSegments =
        style === "length" && hoveredDay
            ? calculateBarSegments(hoveredDay)
            : null;
    const showHoveredUptimeSegment =
        hoveredDay &&
        hoveredSegments &&
        !isMaintenanceStatus(hoveredDay.status) &&
        hoveredSegments.uptime > 0 &&
        hoveredSegments.uptime < 100;

    return (
        <LazyMotion features={domAnimation}>
            <AnimatePresence>
                {hoveredDay && tooltipPosition ? (
                    <ViewportTooltip position={tooltipPosition}>
                        <m.div
                            initial={{ opacity: 0, y: 6, scale: 0.98 }}
                            animate={{
                                opacity: 1,
                                y: 0,
                                scale: 1,
                            }}
                            exit={{ opacity: 0, y: 4, scale: 0.985 }}
                            transition={{
                                opacity: {
                                    duration: 0.14,
                                    ease: [0.2, 0, 0, 1],
                                },
                                y: { duration: 0.14, ease: [0.2, 0, 0, 1] },
                                scale: {
                                    duration: 0.14,
                                    ease: [0.2, 0, 0, 1],
                                },
                            }}
                            className="overflow-hidden rounded-2xl border border-border bg-card shadow-lg"
                        >
                            <div
                                className={cn(
                                    "px-4 py-3",
                                    hoveredDay.status === "operational"
                                        ? "bg-status-operational/12 text-status-operational"
                                        : hoveredDay.status === "degraded"
                                          ? "bg-status-degraded/12 text-status-degraded"
                                          : hoveredDay.status ===
                                              "partial_outage"
                                            ? "bg-status-partial-outage/12 text-status-partial-outage"
                                            : hoveredDay.status ===
                                                "major_outage"
                                              ? "bg-status-major-outage/12 text-status-major-outage"
                                              : hoveredDay.status ===
                                                      "maintenance" ||
                                                  hoveredDay.status ===
                                                      "maintenance_scheduled"
                                                ? "bg-status-maintenance/12 text-status-maintenance"
                                                : "bg-muted text-muted-foreground",
                                )}
                            >
                                <div className="font-semibold text-[12px]">
                                    {statusConfig[hoveredDay.status].label}
                                </div>
                                {isMaintenanceStatus(hoveredDay.status) ? (
                                    <div className="mt-1 text-[12px] opacity-85">
                                        {formatMaintenanceDuration(hoveredDay)}
                                    </div>
                                ) : hoveredDay.duration ? (
                                    <div className="mt-1 text-[12px] opacity-85">
                                        {hoveredDay.duration}
                                    </div>
                                ) : hoveredDay.status !== "unknown" ? (
                                    <div className="mt-1 text-[12px] opacity-85">
                                        {hoveredDay.downtimeMs !== undefined &&
                                        hoveredDay.downtimeMs > 0
                                            ? formatDowntime(
                                                  hoveredDay.downtimeMs,
                                              )
                                            : "No downtime"}
                                    </div>
                                ) : null}
                            </div>
                            <div className="min-w-56 bg-card px-4 py-3 font-medium text-[12px] text-foreground">
                                {new Date(hoveredDay.date).toLocaleDateString(
                                    "en-US",
                                    {
                                        month: "short",
                                        day: "numeric",
                                        year: "numeric",
                                        timeZone: "UTC",
                                    },
                                )}
                            </div>
                            {style === "length" ? (
                                <div className="border-border border-t bg-muted/45 px-4 py-3">
                                    <div className="space-y-1 text-[12px] text-foreground/80">
                                        {showHoveredUptimeSegment ? (
                                            <div>
                                                {hoveredSegments.uptime.toFixed(
                                                    toFixed,
                                                )}
                                                % uptime
                                            </div>
                                        ) : null}
                                        {hoveredSegments &&
                                        hoveredSegments.minor > 0 ? (
                                            <div>
                                                {hoveredSegments.minor.toFixed(
                                                    toFixed,
                                                )}
                                                % minor issues
                                            </div>
                                        ) : null}
                                        {hoveredSegments &&
                                        hoveredSegments.major > 0 ? (
                                            <div>
                                                {hoveredSegments.major.toFixed(
                                                    toFixed,
                                                )}
                                                % major outage
                                            </div>
                                        ) : null}
                                        {hoveredSegments &&
                                        hoveredSegments.critical > 0 ? (
                                            <div>
                                                {hoveredSegments.critical.toFixed(
                                                    toFixed,
                                                )}
                                                % critical outage
                                            </div>
                                        ) : null}
                                        {hoveredSegments &&
                                        hoveredSegments.maintenance > 0 ? (
                                            <div>
                                                {hoveredSegments.maintenance.toFixed(
                                                    toFixed,
                                                )}
                                                % maintenance
                                            </div>
                                        ) : null}
                                        {hoveredSegments &&
                                        hoveredSegments.unknown > 0 ? (
                                            <div>
                                                {hoveredSegments.unknown.toFixed(
                                                    toFixed,
                                                )}
                                                % unknown
                                            </div>
                                        ) : null}
                                    </div>
                                </div>
                            ) : null}
                            {hoveredDay.annotation &&
                            hoveredDay.annotation !==
                                statusConfig[hoveredDay.status].label ? (
                                <div className="border-border border-t bg-muted/45 px-4 py-3">
                                    <div className="font-medium text-[11px] text-muted-foreground">
                                        Related
                                    </div>
                                    <div className="mt-1 max-w-56 text-[12px] text-foreground/80">
                                        {hoveredDay.annotation}
                                    </div>
                                </div>
                            ) : null}
                        </m.div>
                    </ViewportTooltip>
                ) : null}
            </AnimatePresence>
        </LazyMotion>
    );
}
