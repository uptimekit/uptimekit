export type SubscribeVariant = "default" | "flat" | "signal" | "spark";

export const subscribeVariantStyles = {
    default: {
        trigger:
            "inline-flex h-10 items-center justify-center rounded-lg border border-border bg-background px-4 font-medium text-sm shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground",
        button: "inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 font-medium text-primary-foreground text-sm transition-colors hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-60",
    },
    flat: {
        trigger:
            "inline-flex h-9 items-center justify-center rounded-lg border border-border bg-white px-4 font-medium text-foreground text-sm transition-colors hover:bg-neutral-100 dark:bg-muted dark:hover:bg-neutral-700!",
        button: "inline-flex h-9 items-center justify-center rounded-md border border-border bg-white px-4 font-medium text-foreground text-sm transition-colors hover:bg-neutral-100 disabled:pointer-events-none disabled:opacity-60 dark:bg-muted dark:hover:bg-neutral-700!",
    },
    signal: {
        trigger:
            "signal-button inline-flex items-center justify-center rounded-lg px-3 py-1.5 font-medium text-[14px] text-foreground leading-5",
        button: "signal-button inline-flex h-9 items-center justify-center rounded-md px-4 font-medium text-[13px] text-foreground transition-transform duration-150 hover:-translate-y-px disabled:pointer-events-none disabled:opacity-60",
    },
    spark: {
        trigger:
            "inline-flex h-9 items-center justify-center rounded-md bg-foreground px-3 font-medium text-background text-sm transition-colors hover:bg-foreground/90",
        button: "inline-flex h-9 items-center justify-center rounded-md bg-foreground px-4 font-medium text-background text-sm transition-colors hover:bg-foreground/90 disabled:pointer-events-none disabled:opacity-60",
    },
} as const;
