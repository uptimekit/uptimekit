import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
    getWorkerHeartbeatThreshold,
    isWorkerHeartbeatFresh,
} from "@uptimekit/api/lib/worker-status";
import { db } from "@uptimekit/db";
import { organization, user } from "@uptimekit/db/schema/auth";
import { monitor } from "@uptimekit/db/schema/monitors";
import { worker } from "@uptimekit/db/schema/workers";
import { formatDistanceToNow } from "date-fns";
import { and, count, eq, isNull, lt, or } from "drizzle-orm";
import Link from "next/link";
import WorkersMap from "@/components/admin/lazy-workers-map";
import { Badge } from "@/components/ui/badge";
import { Frame, FrameHeader, FramePanel } from "@/components/ui/frame";
import { ListHeader } from "@/components/ui/list-header";
import { Stats } from "@/components/ui/stats";
import { getRegionInfo, isFontAwesomeRegionFlag } from "@/lib/regions";

// Disable prerendering - this page needs database access at runtime
export const dynamic = "force-dynamic";

async function getStats() {
    const heartbeatThreshold = getWorkerHeartbeatThreshold();
    const [
        [userCount],
        [orgCount],
        [monitorCount],
        [workerCount],
        [unreachableWorkerCount],
    ] = await Promise.all([
        db.select({ count: count() }).from(user),
        db.select({ count: count() }).from(organization),
        db.select({ count: count() }).from(monitor),
        db.select({ count: count() }).from(worker),
        db
            .select({ count: count() })
            .from(worker)
            .where(
                and(
                    eq(worker.active, true),
                    or(
                        isNull(worker.lastHeartbeat),
                        lt(worker.lastHeartbeat, heartbeatThreshold),
                    ),
                ),
            ),
    ]);

    return {
        users: userCount?.count || 0,
        orgs: orgCount?.count || 0,
        monitors: monitorCount?.count || 0,
        workers: workerCount?.count || 0,
        unreachableWorkers: unreachableWorkerCount?.count || 0,
    };
}

async function getWorkers() {
    const workers = await db.select().from(worker);
    return workers;
}

function formatHeartbeat(lastHeartbeat: Date | null) {
    if (!lastHeartbeat) {
        return "Never";
    }

    return formatDistanceToNow(new Date(lastHeartbeat), { addSuffix: true });
}

function getWorkerStatus(active: boolean, lastHeartbeat: Date | null) {
    if (!active) {
        return {
            label: "Disabled",
            variant: "secondary" as const,
        };
    }

    if (isWorkerHeartbeatFresh(lastHeartbeat)) {
        return {
            label: "Online",
            variant: "success" as const,
        };
    }

    return {
        dotClassName: "bg-amber-500",
        label: "Offline",
        variant: "error" as const,
    };
}

export default async function AdminPage() {
    const [stats, workers] = await Promise.all([getStats(), getWorkers()]);
    const workerRows = workers.map((worker) => ({
        ...worker,
        status: getWorkerStatus(worker.active, worker.lastHeartbeat),
    }));
    const onlineWorkerCount = workerRows.filter(
        (worker) => worker.status.label === "Online",
    ).length;

    const hasWorkers = stats.workers > 0;
    const hasUnreachableWorkers = stats.unreachableWorkers > 0;
    const systemHealthLabel = !hasWorkers
        ? "No workers"
        : hasUnreachableWorkers
          ? "Degraded"
          : "Operational";
    const systemHealthDescription = !hasWorkers
        ? "No workers registered yet"
        : hasUnreachableWorkers
          ? `${stats.unreachableWorkers} worker${stats.unreachableWorkers === 1 ? "" : "s"} unreachable`
          : "All workers reachable";

    return (
        <div className="space-y-5">
            <ListHeader title="Admin" />
            <Stats
                stats={[
                    {
                        label: "Health",
                        value: systemHealthLabel,
                        note: systemHealthDescription,
                    },
                    { label: "Users", value: stats.users },
                    { label: "Organizations", value: stats.orgs },
                    { label: "Active monitors", value: stats.monitors },
                ]}
            />

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[2fr_1fr]">
                <Frame>
                    <FrameHeader>Where workers run</FrameHeader>
                    <FramePanel className="h-112 overflow-hidden p-0 text-muted-foreground">
                        <WorkersMap />
                    </FramePanel>
                </Frame>

                <Frame className="self-start">
                    <FrameHeader>
                        Workers
                        <span className="ml-auto font-normal text-muted-foreground text-xs">
                            {onlineWorkerCount} of {workers.length} online
                        </span>
                    </FrameHeader>
                    <FramePanel className="p-0">
                        {workers.length === 0 ? (
                            <p className="p-4 text-muted-foreground text-sm">
                                No workers yet.
                            </p>
                        ) : (
                            <ul>
                                {workerRows.map((worker) => {
                                    const { label, Flag } = getRegionInfo(
                                        worker.location,
                                    );
                                    return (
                                        <li
                                            key={worker.id}
                                            className="flex items-center gap-3 not-last:border-b p-3"
                                        >
                                            {isFontAwesomeRegionFlag(Flag) ? (
                                                <FontAwesomeIcon
                                                    icon={Flag}
                                                    className="size-4 shrink-0"
                                                />
                                            ) : (
                                                <Flag
                                                    aria-hidden="true"
                                                    className="size-4 shrink-0 rounded-sm"
                                                />
                                            )}
                                            <Link
                                                href={`/admin/workers/${worker.id}`}
                                                className="min-w-0 flex-1 text-sm"
                                            >
                                                <span className="block truncate font-medium">
                                                    {worker.name}
                                                </span>
                                                <span className="mt-0.5 block truncate text-muted-foreground text-xs">
                                                    {label},{" "}
                                                    {formatHeartbeat(
                                                        worker.lastHeartbeat,
                                                    )}
                                                </span>
                                            </Link>
                                            <Badge
                                                variant={worker.status.variant}
                                            >
                                                {worker.status.label}
                                            </Badge>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </FramePanel>
                </Frame>
            </div>
        </div>
    );
}
