import { faTriangleExclamation } from "@/components/icons";
import { StatusWell } from "@/components/status";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** The parts of a query that tell "still loading" from "failed". */
export interface ListQuery {
    isLoading: boolean;
    isError: boolean;
    isFetching: boolean;
    refetch: () => unknown;
}

/** Stands in for a list that could not load, so it never looks empty. */
export function LoadFailed({
    query,
    className,
}: {
    query: ListQuery;
    className?: string;
}) {
    return (
        <div
            role="alert"
            className={cn("flex items-center gap-3 text-sm", className)}
        >
            <StatusWell icon={faTriangleExclamation} tone="error" />
            <span className="flex-1">Could not load this.</span>
            <Button
                size="sm"
                variant="outline"
                loading={query.isFetching}
                onClick={() => query.refetch()}
            >
                Retry
            </Button>
        </div>
    );
}
