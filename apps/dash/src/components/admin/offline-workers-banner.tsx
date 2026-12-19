"use client";

import { faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { authClient } from "@/lib/auth-client";
import { orpc } from "@/utils/orpc";

export function OfflineWorkersBanner() {
    const { data: session } = authClient.useSession();
    const isAdmin = session?.user?.role === "admin";

    const { data } = useQuery({
        ...orpc.workers.list.queryOptions({
            input: {
                status: "offline",
                limit: 10,
                offset: 0,
            },
        }),
        enabled: isAdmin,
        refetchInterval: 60_000,
    });

    const activeOfflineWorkers =
        data?.items.filter((worker) => worker.active) ?? [];

    if (!isAdmin || activeOfflineWorkers.length === 0) {
        return null;
    }

    const workerNames = activeOfflineWorkers
        .slice(0, 3)
        .map((worker) => worker.name)
        .join(", ");
    const remainingCount = activeOfflineWorkers.length - 3;
    const summary =
        remainingCount > 0
            ? `${workerNames} and ${remainingCount} more`
            : workerNames;

    return (
        <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-amber-700 text-sm dark:text-amber-300"
        >
            <div className="flex min-w-0 items-center gap-2.5">
                <FontAwesomeIcon
                    icon={faTriangleExclamation}
                    className="h-4 w-4 shrink-0 text-amber-500"
                />
                <span className="truncate">
                    {activeOfflineWorkers.length === 1
                        ? `Worker ${summary} is offline and not reporting monitor checks.`
                        : `${activeOfflineWorkers.length} workers (${summary}) are offline and not reporting monitor checks.`}
                </span>
            </div>
            <Link
                href="/admin/workers"
                className="shrink-0 font-medium underline underline-offset-4 hover:text-amber-900 dark:hover:text-amber-100"
            >
                View workers
            </Link>
        </div>
    );
}
