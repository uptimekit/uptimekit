import type * as React from "react";
import { type ListQuery, LoadFailed } from "@/components/ui/load-failed";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

/** `card` is for lists of records: put it straight inside a Frame. */
export function Table({
    className,
    variant = "default",
    ...props
}: React.ComponentProps<"table"> & {
    variant?: "default" | "card";
}): React.ReactElement {
    return (
        <div
            className={cn(
                "relative w-full overflow-x-auto",
                variant === "card" &&
                    "rounded-xl border bg-card bg-clip-padding shadow-xs/5 before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-xl)-1px)] before:shadow-[0_1px_--theme(--color-black/4%)] dark:before:shadow-[0_-1px_--theme(--color-white/6%)]",
            )}
            data-slot="table-container"
            data-variant={variant}
        >
            <table
                className={cn("w-full caption-bottom text-sm", className)}
                data-slot="table"
                {...props}
            />
        </div>
    );
}

export function TableHeader({
    className,
    ...props
}: React.ComponentProps<"thead">): React.ReactElement {
    return (
        <thead
            className={cn("[&_tr]:border-b", className)}
            data-slot="table-header"
            {...props}
        />
    );
}

export function TableBody({
    className,
    ...props
}: React.ComponentProps<"tbody">): React.ReactElement {
    return (
        <tbody
            className={cn("relative [&_tr:last-child]:border-0", className)}
            data-slot="table-body"
            {...props}
        />
    );
}

export function TableRow({
    className,
    ...props
}: React.ComponentProps<"tr">): React.ReactElement {
    return (
        <tr
            className={cn(
                "relative border-b transition-colors not-in-data-[slot=table-header]:hover:bg-foreground/2 data-[state=selected]:bg-foreground/4",
                className,
            )}
            data-slot="table-row"
            {...props}
        />
    );
}

export function TableHead({
    className,
    ...props
}: React.ComponentProps<"th">): React.ReactElement {
    return (
        <th
            className={cn(
                "h-10 whitespace-nowrap in-data-[variant=card]:px-3.5 px-2.5 text-left align-middle font-medium text-muted-foreground leading-none has-[[role=checkbox]]:w-px has-[[role=checkbox]]:pe-0",
                className,
            )}
            data-slot="table-head"
            {...props}
        />
    );
}

export function TableCell({
    className,
    ...props
}: React.ComponentProps<"td">): React.ReactElement {
    return (
        <td
            className={cn(
                "whitespace-nowrap p-2.5 in-data-[variant=card]:px-3.5 in-data-[variant=card]:py-3 align-middle leading-none has-[[role=checkbox]]:w-px has-[[role=checkbox]]:pe-0",
                className,
            )}
            data-slot="table-cell"
            {...props}
        />
    );
}

/** Opens a record from anywhere on its row, except from the row's own links and controls. */
export function onRowClick(open: () => void) {
    return (event: React.MouseEvent<HTMLElement>) => {
        const target = event.target as Element;
        // A menu or dialog opened from the row still bubbles here through React.
        const isInRow = event.currentTarget.contains(target);
        if (isInRow && !target.closest("a, button, [role=checkbox]")) open();
    };
}

/** The only row of a table that is loading, failed to load or has nothing to show. */
export function TablePlaceholder({
    colSpan,
    query,
    children,
}: {
    colSpan: number;
    query: ListQuery;
    children: React.ReactNode;
}) {
    return (
        <TableRow className="hover:bg-transparent!">
            <TableCell colSpan={colSpan}>
                {query.isLoading ? (
                    <Spinner className="mx-auto my-12 size-5 text-muted-foreground" />
                ) : query.isError ? (
                    <LoadFailed query={query} />
                ) : (
                    children
                )}
            </TableCell>
        </TableRow>
    );
}
