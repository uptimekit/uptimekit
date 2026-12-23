"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { faTriangleExclamation } from "@/components/icons";
import { authClient } from "@/lib/auth-client";
import { orpc } from "@/utils/orpc";

export function OfflineWorkersBanner() {
    const { data: session } = authClient.useSession();
    const isAdmin = session?.user?.role === "admin";

    const { data } = useQuery({
        ...orpc.workers.list.queryOptions({
            input: {
                status: "offline",
                activeOnly: true,
                limit: 3,
                offset: 0,
            },
        }),
        enabled: isAdmin,
        refetchInterval: 60_000,
    });

    const totalOffline = data?.total ?? 0;
    const previewWorkers = data?.items ?? [];

    if (!isAdmin || totalOffline === 0) {
        return null;
    }

    const workerNames = previewWorkers.map((worker) => worker.name).join(", ");
    const remainingCount = totalOffline - previewWorkers.length;
    const summary =
        remainingCount > 0
            ? `${workerNames} and ${remainingCount} more`
            : workerNames;

    return (
        <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-xl bg-warning/8 px-4 py-2.5 text-sm text-warning-foreground dark:bg-warning/12"
        >
            <div className="flex min-w-0 items-center gap-2.5">
                <FontAwesomeIcon
                    icon={faTriangleExclamation}
                    className="size-4 shrink-0"
                />
                <span className="truncate">
                    {totalOffline === 1
                        ? `Worker ${summary} is offline and not reporting monitor checks.`
                        : `${totalOffline} workers (${summary}) are offline and not reporting monitor checks.`}
                </span>
            </div>
            <Link
                href="/admin/workers"
                className="shrink-0 font-medium underline underline-offset-4 hover:no-underline"
            >
                View workers
            </Link>
        </div>
    );
}
