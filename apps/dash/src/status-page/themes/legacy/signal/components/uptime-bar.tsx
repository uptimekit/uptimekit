import { UptimeBars } from "@/status-page/components/uptime-bars";
import { buildUptimeSegments } from "@/status-page/lib/uptime";
import { cn } from "@/status-page/lib/utils";
import { statusConfig } from "@/status-page/themes/status-config";
import type { UptimeDay } from "@/status-page/themes/types";

export function UptimePreview({ days }: { days: UptimeDay[] }) {
    return (
        <div
            className="hidden h-1.5 w-28 grid-cols-[repeat(14,minmax(0,1fr))] gap-x-[3px] min-[400px]:grid"
            aria-hidden="true"
        >
            {buildUptimeSegments(days.slice(-14)).map((segment) => (
                <div
                    key={segment.start}
                    className={cn(
                        "h-1.5 rounded-full",
                        statusConfig[segment.status].bgColor,
                    )}
                    style={{
                        gridColumn: `${segment.start + 1} / span ${segment.length}`,
                    }}
                />
            ))}
        </div>
    );
}

export function UptimeBar({
    label,
    days,
}: {
    label: string;
    days: UptimeDay[];
}) {
    return (
        <div className="relative">
            <div className="mb-3 flex items-center justify-between px-0.5 text-muted-foreground text-sm leading-[1.2] min-[600px]:text-base">
                <span className="font-medium">{days.length} days ago</span>
                <span className="font-[450]">Today</span>
            </div>
            <UptimeBars label={label} days={days} style="signal" />
        </div>
    );
}
