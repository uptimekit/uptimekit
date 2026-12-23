import { useHydrated } from "@/hooks/use-hydrated";
import { authClient } from "@/lib/auth-client";

/** Whether the user may change things in this organization; members can only look. */
export function useCanManage() {
    const { data: organization } = authClient.useActiveOrganization();
    const { data: session } = authClient.useSession();
    // The server has no session here, so the first render must not use it either.
    const isMounted = useHydrated();
    if (!isMounted || !session) return false;

    const role = organization?.members?.find(
        ({ userId }) => userId === session.user.id,
    )?.role;
    return role === "owner" || role === "admin";
}
