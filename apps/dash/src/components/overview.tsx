"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNowStrict } from "date-fns";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { sileo } from "sileo";
import {
    faCircleCheck,
    faGaugeHigh,
    faPlus,
    faSignal,
} from "@/components/icons";
import { LocalizedDateTime } from "@/components/localized-date-time";
import { LatencySparkline } from "@/components/monitors/latency-sparkline";
import { useStatusPageDomain } from "@/components/providers/status-page-domain-provider";
import {
    EmptyList,
    getIncidentStatus,
    getIncidentStatusLook,
    getMonitorStatusLook,
    IncidentWell,
    StatusBadge,
    StatusWell,
} from "@/components/status";
import { Button } from "@/components/ui/button";
import { Frame, FrameHeader, FramePanel } from "@/components/ui/frame";
import { ListHeader } from "@/components/ui/list-header";
import { Skeleton } from "@/components/ui/skeleton";
import {
    onRowClick,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { useOpenIncidents } from "@/hooks/use-open-incidents";
import { authClient } from "@/lib/auth-client";
import { getStatusPageUrl } from "@/lib/status-page-url";
import { client, orpc } from "@/utils/orpc";

const MONITOR_ROWS = 8;
const PAGE_ROWS = 5;
const statusOrder = ["down", "degraded", "maintenance", "pending", "up"];

type Incident = NonNullable<
    ReturnType<typeof useOpenIncidents>["data"]
>[number];

function joinNames(names: string[]) {
    if (names.length === 0) return "No monitors";
    if (names.length <= 2) return names.join(" and ");
    return `${names[0]} and ${names.length - 1} more`;
}

function ListSkeleton() {
    return (
        <FramePanel className="space-y-3">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
        </FramePanel>
    );
}

function OpenIncidentRow({ incident }: { incident: Incident }) {
    const queryClient = useQueryClient();
    const isAcknowledged = Boolean(incident.acknowledgedAt);
    const { mutate, isPending } = useMutation({
        mutationFn: () =>
            isAcknowledged
                ? client.incidents.resolve({ id: incident.id })
                : client.incidents.acknowledge({ id: incident.id }),
        onSuccess: () => {
            sileo.success({
                title: isAcknowledged
                    ? "Incident resolved"
                    : "Incident acknowledged",
            });
            void queryClient.invalidateQueries({
                queryKey: orpc.incidents.key(),
            });
            void queryClient.invalidateQueries({
                queryKey: orpc.monitors.list.key(),
            });
        },
        onError: () => sileo.error({ title: "Failed to update incident" }),
    });

    return (
        <li className="flex flex-wrap items-center gap-3 not-last:border-b p-3">
            <IncidentWell incident={incident} />
            <Link
                href={`/incidents/${incident.id}`}
                className="min-w-0 flex-1 basis-40 text-sm"
            >
                <span className="block truncate font-medium">
                    {incident.title}
                </span>
                <span className="mt-0.5 block truncate text-muted-foreground text-xs">
                    {joinNames(
                        incident.monitors.map(({ monitor }) => monitor.name),
                    )}
                    , for{" "}
                    {formatDistanceToNowStrict(new Date(incident.startedAt))}
                    {!isAcknowledged && ". Nobody has picked this up."}
                </span>
            </Link>
            <Button
                size="sm"
                variant={isAcknowledged ? "outline" : "default"}
                loading={isPending}
                onClick={() => mutate()}
            >
                {isAcknowledged ? "Resolve" : "Acknowledge"}
            </Button>
        </li>
    );
}

function MonitorsFrame() {
    const router = useRouter();
    const { data } = useQuery({
        ...orpc.monitors.list.queryOptions({ input: { limit: 1000 } }),
        refetchInterval: 60_000,
    });
    const monitors = (data?.items ?? [])
        .filter((monitor) => monitor.active)
        .sort(
            (a, b) =>
                statusOrder.indexOf(a.status) - statusOrder.indexOf(b.status),
        )
        .slice(0, MONITOR_ROWS);
    const { data: latencies } = useQuery({
        ...orpc.monitors.getBatchLatencySparkline.queryOptions({
            input: { monitorIds: monitors.map((monitor) => monitor.id) },
        }),
        enabled: monitors.length > 0,
    });

    return (
        <Frame>
            <FrameHeader>
                Monitors
                {data && (
                    <span className="font-normal text-muted-foreground text-xs">
                        {data.total}, problems first
                    </span>
                )}
                <Button
                    className="ml-auto"
                    size="sm"
                    variant="ghost"
                    render={<Link href="/monitors" />}
                >
                    View all
                </Button>
            </FrameHeader>
            {!data ? (
                <ListSkeleton />
            ) : monitors.length === 0 ? (
                <FramePanel className="p-0">
                    <EmptyList
                        icon={faSignal}
                        title="No active monitors"
                        description="Create one to start checking a website or service."
                    >
                        <Button render={<Link href="/monitors/new" />}>
                            Create monitor
                        </Button>
                    </EmptyList>
                </FramePanel>
            ) : (
                <Table variant="card">
                    <TableHeader>
                        <TableRow>
                            <TableHead>Monitor</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead className="min-w-64 max-md:hidden">
                                Latest checks
                            </TableHead>
                            <TableHead className="text-right">
                                Response
                            </TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {monitors.map((monitor) => {
                            const latency = latencies?.[monitor.id] ?? [];
                            return (
                                <TableRow
                                    key={monitor.id}
                                    className="cursor-pointer"
                                    onClick={onRowClick(() =>
                                        router.push(`/monitors/${monitor.id}`),
                                    )}
                                >
                                    <TableCell className="w-full max-w-0 font-medium">
                                        <Link
                                            href={`/monitors/${monitor.id}`}
                                            className="block truncate leading-5"
                                        >
                                            {monitor.name}
                                        </Link>
                                    </TableCell>
                                    <TableCell>
                                        <StatusBadge
                                            look={getMonitorStatusLook(monitor)}
                                        />
                                    </TableCell>
                                    <TableCell className="min-w-64 max-md:hidden lg:min-w-96">
                                        <LatencySparkline data={latency} />
                                    </TableCell>
                                    <TableCell className="text-right tabular-nums">
                                        {latency.length > 0
                                            ? `${Math.round(latency[latency.length - 1])} ms`
                                            : "–"}
                                    </TableCell>
                                </TableRow>
                            );
                        })}
                    </TableBody>
                </Table>
            )}
        </Frame>
    );
}

function StatusPagesFrame() {
    const domain = useStatusPageDomain();
    const { data } = useQuery(
        orpc.statusPages.list.queryOptions({ input: { limit: PAGE_ROWS } }),
    );

    return (
        <Frame>
            <FrameHeader>
                Status pages
                <Button
                    className="ml-auto"
                    size="sm"
                    variant="ghost"
                    render={<Link href="/status-pages" />}
                >
                    View all
                </Button>
            </FrameHeader>
            {!data ? (
                <ListSkeleton />
            ) : (
                <FramePanel className="p-0">
                    {data.items.length === 0 ? (
                        <EmptyList
                            icon={faGaugeHigh}
                            title="No status pages"
                            description="Show your customers what is working."
                        />
                    ) : (
                        <ul>
                            {data.items.map((page) => (
                                <li
                                    key={page.id}
                                    className="flex items-center gap-3 not-last:border-b p-3"
                                >
                                    <StatusWell icon={faGaugeHigh} />
                                    <Link
                                        href={
                                            `/status-pages/${page.id}/settings` as Route
                                        }
                                        className="min-w-0 flex-1 text-sm"
                                    >
                                        <span className="block truncate font-medium">
                                            {page.name}
                                        </span>
                                        <span className="mt-0.5 block truncate text-muted-foreground text-xs">
                                            {page.monitorsCount}{" "}
                                            {page.monitorsCount === 1
                                                ? "monitor"
                                                : "monitors"}
                                            {!page.public && ", private"}
                                        </span>
                                    </Link>
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        render={
                                            // biome-ignore lint/a11y/useAnchorContent: Button adds the text
                                            <a
                                                href={getStatusPageUrl(
                                                    page,
                                                    domain,
                                                )}
                                                target="_blank"
                                                rel="noreferrer"
                                            />
                                        }
                                    >
                                        Open
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    )}
                </FramePanel>
            )}
        </Frame>
    );
}

function MaintenanceFrame() {
    const { data } = useQuery(
        orpc.incidents.list.queryOptions({
            input: { status: "open", severity: "maintenance", limit: 50 },
        }),
    );
    if (!data) return <Skeleton className="h-40 rounded-2xl" />;

    const planned = data.items
        .filter((incident) => getIncidentStatus(incident) !== "completed")
        .reverse()
        .slice(0, PAGE_ROWS);

    return (
        <Frame className="self-start">
            <FrameHeader>Maintenance</FrameHeader>
            <FramePanel className="p-0">
                {planned.length === 0 ? (
                    <p className="p-4 text-muted-foreground text-sm">
                        Nothing planned.
                    </p>
                ) : (
                    <ul>
                        {planned.map((incident) => (
                            <li
                                key={incident.id}
                                className="flex items-center gap-3 not-last:border-b p-3"
                            >
                                <IncidentWell incident={incident} />
                                <Link
                                    href={`/incidents/${incident.id}`}
                                    className="min-w-0 flex-1 text-sm"
                                >
                                    <span className="block truncate font-medium">
                                        {incident.title}
                                    </span>
                                    <span className="mt-0.5 block text-muted-foreground text-xs">
                                        <LocalizedDateTime
                                            value={incident.startedAt}
                                        />
                                    </span>
                                </Link>
                                <StatusBadge
                                    look={getIncidentStatusLook(incident)}
                                />
                            </li>
                        ))}
                    </ul>
                )}
            </FramePanel>
        </Frame>
    );
}

export function Overview() {
    const { data: organization } = authClient.useActiveOrganization();
    const { data: incidents } = useOpenIncidents();
    const count = incidents?.length ?? 0;

    return (
        <>
            <ListHeader
                title={
                    count === 0
                        ? (organization?.name ?? "Overview")
                        : count === 1
                          ? "1 thing needs you"
                          : `${count} things need you`
                }
            >
                <Button
                    variant="outline"
                    render={<Link href="/monitors/new" />}
                >
                    <FontAwesomeIcon icon={faPlus} />
                    Create monitor
                </Button>
                <Button render={<Link href="/incidents/new" />}>
                    Report incident
                </Button>
            </ListHeader>
            {!incidents ? (
                <Frame>
                    <ListSkeleton />
                </Frame>
            ) : (
                <Frame>
                    <FramePanel className="p-0">
                        {count === 0 ? (
                            <div className="flex items-center gap-3 p-3 text-sm">
                                <StatusWell
                                    icon={faCircleCheck}
                                    tone="success"
                                />
                                No open incidents
                            </div>
                        ) : (
                            <ul>
                                {incidents.map((incident) => (
                                    <OpenIncidentRow
                                        key={incident.id}
                                        incident={incident}
                                    />
                                ))}
                            </ul>
                        )}
                    </FramePanel>
                </Frame>
            )}
            <MonitorsFrame />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[3fr_2fr]">
                <StatusPagesFrame />
                <MaintenanceFrame />
            </div>
        </>
    );
}
