import { UptimeBars } from "@/status-page/components/uptime-bars";
import { cn } from "@/status-page/lib/utils";
import type { UptimeDay } from "@/status-page/themes/types";

interface UptimeBarProps {
    label: string;
    days: UptimeDay[];
    className?: string;
    style?: "normal" | "length" | "signal";
}

function Range({ days, className }: { days: number; className: string }) {
    return (
        <div
            className={cn(
                "flex select-none justify-between text-muted-foreground text-xs",
                className,
            )}
        >
            <span>{days} days ago</span>
            <div className="mx-4 my-auto hidden h-px flex-1 bg-border/30 sm:block" />
            <span>Today</span>
        </div>
    );
}

export function UptimeBar({
    label,
    days,
    className,
    style = "normal",
}: UptimeBarProps) {
    return (
        <div className={cn("relative w-full", className)}>
            {style === "signal" ? (
                <Range days={days.length} className="mb-3" />
            ) : null}
            <UptimeBars
                label={label}
                days={days}
                style={style}
                className="h-9 gap-px"
                dayClassName="first:rounded-l-md last:rounded-r-md"
            />
            {style === "signal" ? null : (
                <Range days={days.length} className="mt-2" />
            )}
        </div>
    );
}
