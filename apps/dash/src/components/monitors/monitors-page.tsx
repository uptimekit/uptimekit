import { dehydrate, HydrationBoundary } from "@tanstack/react-query";
import { createLoader, type SearchParams } from "nuqs/server";
import { Suspense } from "react";
import { MonitorsTable } from "@/components/monitors/table";
import { getServerOrpc } from "@/utils/orpc.server";
import { getQueryClient } from "@/utils/query-client";
import { getMonitorsListInput, monitorListSearchParams } from "./list-query";

const loadMonitorListFilters = createLoader(monitorListSearchParams);

/**
 * Server-rendered monitors page. The list, its filter options and the latency
 * sparklines are fetched in-process during the render, so the table hydrates
 * with data instead of waiting for its JavaScript, then for the list, before
 * requesting sparklines.
 */
export async function MonitorsPage({
    searchParams,
}: {
    searchParams: Promise<SearchParams>;
}) {
    const queryClient = getQueryClient();
    const orpc = getServerOrpc();
    const filters = await loadMonitorListFilters(searchParams);
    const listOptions = orpc.monitors.list.queryOptions({
        input: getMonitorsListInput(filters),
    });

    await Promise.all([
        queryClient.prefetchQuery(listOptions),
        queryClient.prefetchQuery(orpc.monitors.listGroups.queryOptions()),
        queryClient.prefetchQuery(orpc.monitors.listTags.queryOptions()),
    ]);

    const monitorIds =
        queryClient
            .getQueryData(listOptions.queryKey)
            ?.items.map((monitor) => monitor.id) ?? [];
    if (monitorIds.length > 0) {
        await queryClient.prefetchQuery(
            orpc.monitors.getBatchLatencySparkline.queryOptions({
                input: { monitorIds },
            }),
        );
    }

    return (
        <div className="flex flex-1 flex-col pb-8">
            <HydrationBoundary state={dehydrate(queryClient)}>
                <Suspense
                    fallback={
                        <div className="flex flex-1 items-center justify-center py-12 text-muted-foreground">
                            Loading monitors...
                        </div>
                    }
                >
                    <MonitorsTable />
                </Suspense>
            </HydrationBoundary>
        </div>
    );
}
