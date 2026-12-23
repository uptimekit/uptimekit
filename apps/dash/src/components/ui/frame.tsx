import type * as React from "react";
import { cn } from "@/lib/utils";

/** A muted surround for a titled work area; its panels or card table sit inside. */
export function Frame({ className, ...props }: React.ComponentProps<"div">) {
    return (
        <div
            className={cn(
                "relative flex flex-col gap-1 rounded-2xl bg-muted/72 p-1",
                className,
            )}
            data-slot="frame"
            {...props}
        />
    );
}

export function FrameHeader({
    className,
    ...props
}: React.ComponentProps<"header">) {
    return (
        <header
            className={cn(
                "flex min-h-11 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 font-semibold text-sm",
                className,
            )}
            data-slot="frame-header"
            {...props}
        />
    );
}

export function FramePanel({
    className,
    ...props
}: React.ComponentProps<"div">) {
    return (
        <div
            className={cn(
                "relative rounded-xl border bg-background bg-clip-padding p-5 shadow-xs/5 before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-xl)-1px)] before:shadow-[0_1px_--theme(--color-black/4%)] dark:before:shadow-[0_-1px_--theme(--color-white/6%)]",
                className,
            )}
            data-slot="frame-panel"
            {...props}
        />
    );
}
