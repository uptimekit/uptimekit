import { useQuery } from "@tanstack/react-query";
import { authClient } from "@/lib/auth-client";
import { orpc } from "@/utils/orpc";

/** Problems that are going on right now, without maintenance. */
export function useOpenIncidents() {
    const { data: organization } = authClient.useActiveOrganization();

    return useQuery({
        ...orpc.incidents.list.queryOptions({
            input: { status: "open", limit: 100 },
        }),
        enabled: Boolean(organization?.id),
        refetchInterval: 60_000,
        select: ({ items }) =>
            items.filter((incident) => incident.severity !== "maintenance"),
    });
}
