import { useQuery } from "@tanstack/react-query";
import { authClient } from "@/lib/auth-client";
import { orpc } from "@/utils/orpc";

/** The newest problems that are going on, without maintenance, and how many there are. */
export function useOpenIncidents() {
    const { data: organization } = authClient.useActiveOrganization();

    return useQuery({
        ...orpc.incidents.list.queryOptions({
            input: { status: "open", excludeMaintenance: true, limit: 10 },
        }),
        enabled: Boolean(organization?.id),
        refetchInterval: 60_000,
    });
}
