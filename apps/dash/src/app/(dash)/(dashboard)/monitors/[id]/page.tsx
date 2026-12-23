"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import Link from "next/link";
import { useParams } from "next/navigation";
import { sileo } from "sileo";
import { faClock, faGlobe } from "@/components/icons";
import { AvailabilityTable } from "@/components/monitors/availability-table";
import { MonitorCards } from "@/components/monitors/monitor-cards";
import { ResponseTimeChart } from "@/components/monitors/response-time-chart";
import { StatusCodePieChart } from "@/components/monitors/status-code-pie-chart";
import { MonitorActions } from "@/components/monitors/table";
import { getMonitorStatusLook, StatusBadge } from "@/components/status";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { client, orpc } from "@/utils/orpc";

const STATUS_CODE_MONITOR_TYPES = new Set(["http", "http-json", "keyword"]);

function getPauseDescription(pauseReason?: string | null) {
    switch (pauseReason) {
        case "org_active_monitor_limit":
            return "Paused automatically after the organization active monitor limit was lowered.";
        case "org_region_limit":
            return "Paused automatically after the organization region limit was lowered.";
        case "worker_deleted":
            return "Paused automatically because all assigned workers were removed.";
        default:
            return "Paused";
    }
}

function getSafeHttpHref(rawUrl: unknown) {
    if (typeof rawUrl !== "string") {
        return null;
    }

    try {
        const url = new URL(rawUrl);

        if (url.protocol !== "http:" && url.protocol !== "https:") {
            return null;
        }

        return url.href;
    } catch {
        return null;
    }
}

export default function MonitorDetailsPage() {
    const queryClient = useQueryClient();
    const params = useParams();
    const id = params.id as string;

    const {
        data: monitor,
        isError: monitorQueryFailed,
        isLoading: loadingMonitor,
    } = useQuery(orpc.monitors.get.queryOptions({ input: { id } }));

    const { data: availability, isLoading: loadingAvailability } = useQuery(
        orpc.monitors.getAvailability.queryOptions({
            input: { monitorId: id },
        }),
    );

    const { mutate: toggleMonitor, isPending: isToggling } = useMutation({
        mutationFn: ({ id, active }: { id: string; active: boolean }) =>
            client.monitors.toggle({ id, active }),
        onSuccess: () => {
            sileo.success({ title: "Monitor updated" });
            queryClient.invalidateQueries({
                queryKey: orpc.monitors.get.key({ input: { id } }),
            });
            queryClient.invalidateQueries({
                queryKey: orpc.monitors.list.key(),
            });
        },
        onError: () => sileo.error({ title: "Failed to update monitor" }),
    });

    if (loadingMonitor) {
        return <MonitorSkeleton />;
    }

    if (monitorQueryFailed) {
        return (
            <div className="flex flex-col items-center justify-center py-10">
                <h2 className="font-bold text-xl">Unable to load monitor</h2>
                <Button
                    className="mt-4"
                    onClick={() =>
                        queryClient.invalidateQueries({
                            queryKey: orpc.monitors.get.key({
                                input: { id },
                            }),
                        })
                    }
                >
                    Retry
                </Button>
            </div>
        );
    }

    if (!monitor) {
        return (
            <div className="flex flex-col items-center justify-center py-10">
                <h2 className="font-bold text-xl">Monitor not found</h2>
                <Button
                    className="mt-4"
                    render={<Link href="/monitors">Go back to monitors</Link>}
                />
            </div>
        );
    }

    const isExternal = monitor.type === "instatus";

    // Calculate current status duration
    let currentStatusDuration = "-";
    if (monitor) {
        if (monitor.status === "up") {
            const neverDown = availability?.all?.incidentCount === 0;
            if (neverDown && monitor.createdAt) {
                currentStatusDuration = formatDistanceToNow(
                    new Date(monitor.createdAt),
                );
            } else if (monitor.lastStatusChange) {
                currentStatusDuration = formatDistanceToNow(
                    new Date(monitor.lastStatusChange),
                );
            } else if (monitor.createdAt) {
                // Fallback to createdAt if no changes
                currentStatusDuration = formatDistanceToNow(
                    new Date(monitor.createdAt),
                );
            }
        } else if (monitor.lastStatusChange) {
            currentStatusDuration = formatDistanceToNow(
                new Date(monitor.lastStatusChange),
            );
        }
    }

    // Get display target based on monitor type
    const getMonitorTarget = () => {
        const config = monitor.config as Record<string, any>;
        switch (monitor.type) {
            case "tcp":
                return `${config.hostname}:${config.port}`;
            case "dns":
                return `${config.recordType || "A"} ${config.hostname}`;
            case "ping":
                return config.hostname;
            default:
                return config.url;
        }
    };
    const monitorTarget = getMonitorTarget();
    const monitorHref =
        monitor.type === "http" ? getSafeHttpHref(monitorTarget) : null;
    const statusReason = (monitor as any).statusReason as string | null;
    const showStatusCodeChart = STATUS_CODE_MONITOR_TYPES.has(monitor.type);
    const isHttpsMonitor =
        showStatusCodeChart &&
        typeof monitorTarget === "string" &&
        monitorTarget.toLowerCase().startsWith("https://");

    return (
        <div className="flex flex-col gap-6">
            {/* Header */}
            <div className="flex flex-wrap items-start gap-3">
                <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <h1 className="font-semibold text-2xl">
                            {monitor.name}
                        </h1>
                        <StatusBadge look={getMonitorStatusLook(monitor)} />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-sm">
                        <FontAwesomeIcon
                            icon={faGlobe}
                            className="h-3.5 w-3.5"
                        />
                        {monitorHref ? (
                            <a
                                href={monitorHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="break-all font-mono hover:underline"
                            >
                                {monitorTarget}
                            </a>
                        ) : (
                            <span className="break-all font-mono">
                                {monitorTarget}
                            </span>
                        )}
                        {!isExternal && (
                            <>
                                <span className="select-none">·</span>
                                <FontAwesomeIcon
                                    icon={faClock}
                                    className="h-3.5 w-3.5"
                                />
                                <span className="select-none">
                                    Checked every {monitor.interval}s
                                </span>
                            </>
                        )}
                    </div>
                    {!monitor.active && monitor.pauseReason && (
                        <p className="text-sm text-warning-foreground">
                            {getPauseDescription(monitor.pauseReason)}
                        </p>
                    )}
                    {(monitor.status === "degraded" ||
                        monitor.status === "pending") &&
                        statusReason && (
                            <p
                                className={cn(
                                    "max-w-3xl text-sm",
                                    monitor.status === "degraded"
                                        ? "text-warning-foreground"
                                        : "text-muted-foreground",
                                )}
                            >
                                {statusReason}
                            </p>
                        )}
                </div>
                <div className="ml-auto flex items-center gap-2">
                    <Button
                        variant="outline"
                        size="sm"
                        render={<Link href={`/monitors/${id}/edit`}>Edit</Link>}
                    />
                    <Button
                        variant={monitor.active ? "outline" : "default"}
                        size="sm"
                        onClick={() =>
                            toggleMonitor({
                                id: monitor.id,
                                active: !monitor.active,
                            })
                        }
                        disabled={isToggling}
                    >
                        {monitor.active ? "Pause" : "Resume"}
                    </Button>
                    <MonitorActions monitor={monitor} placement="header" />
                </div>
            </div>

            {!isExternal ? (
                <>
                    {/* Monitor Cards */}
                    <MonitorCards
                        monitor={monitor}
                        currentStatusDuration={currentStatusDuration}
                        incidentCount={availability?.today?.incidentCount || 0}
                    />

                    {/* Response Time Chart */}
                    <ResponseTimeChart
                        monitorId={id}
                        workerIds={(monitor.workerIds as string[]) || []}
                        monitorType={monitor.type}
                        isHttps={isHttpsMonitor}
                        workers={monitor.workers || []}
                    />

                    {showStatusCodeChart && (
                        <StatusCodePieChart monitorId={id} />
                    )}

                    {/* Availability Stats Table */}
                    <div className="space-y-4">
                        <AvailabilityTable
                            data={availability}
                            isLoading={loadingAvailability}
                        />
                    </div>
                </>
            ) : (
                <p className="flex items-center justify-center text-xl">
                    External monitor
                </p>
            )}
        </div>
    );
}

function MonitorSkeleton() {
    return (
        <div className="flex flex-col gap-6">
            <div className="flex items-center gap-4">
                <Skeleton className="h-10 w-10" />
                <div className="flex flex-col gap-2">
                    <Skeleton className="h-8 w-48" />
                    <Skeleton className="h-4 w-32" />
                </div>
                <div className="ml-auto">
                    <Skeleton className="h-10 w-48" />
                </div>
            </div>
            <div className="grid gap-6 md:grid-cols-2">
                <Skeleton className="h-32" />
                <Skeleton className="h-32 md:col-span-2" />
            </div>
        </div>
    );
}
