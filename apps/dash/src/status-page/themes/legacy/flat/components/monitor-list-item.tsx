import { faCircleInfo } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
} from "@/status-page/components/ui/tooltip";
import { cn } from "@/status-page/lib/utils";
import { statusConfig } from "@/status-page/themes/status-config";
import type { StatusType, UptimeDay } from "@/status-page/themes/types";
import { StatusDot } from "./status-indicator";
import { UptimeBar } from "./uptime-bar";

interface MonitorListItemProps {
    name: string;
    status: StatusType;
    uptimePercentage: number;
    history: UptimeDay[];
    displayStyle?: "history" | "status";
    className?: string;
    description?: string | null;
    barStyle?: "normal" | "length" | "signal";
    toFixed?: number;
    variant?: "list" | "card";
}

export function MonitorListItem({
    name,
    status,
    uptimePercentage,
    history,
    displayStyle = "history",
    className,
    description,
    barStyle = "normal",
    toFixed = 2,
    variant = "list",
}: MonitorListItemProps) {
    const isCard = variant === "card";

    if (displayStyle === "status") {
        return (
            <div
                className={cn(
                    "group",
                    isCard ? "h-full" : "py-3 first:pt-0 last:pb-0",
                    className,
                )}
            >
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                        <StatusDot status={status} />
                        <h3 className="font-medium text-base text-foreground">
                            {name}
                        </h3>
                        {description && (
                            <Tooltip>
                                <TooltipTrigger
                                    render={
                                        <button
                                            type="button"
                                            className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                            aria-label="More information"
                                        />
                                    }
                                >
                                    <FontAwesomeIcon
                                        icon={faCircleInfo}
                                        className="h-3.5 w-3.5 text-muted-foreground/60"
                                    />
                                </TooltipTrigger>
                                <TooltipContent>
                                    <p className="max-w-xs text-sm">
                                        {description}
                                    </p>
                                </TooltipContent>
                            </Tooltip>
                        )}
                    </div>
                    <div
                        className={cn(
                            "font-medium text-xs",
                            statusConfig[status]?.color ||
                                "text-muted-foreground",
                        )}
                    >
                        {statusConfig[status]?.label || status || "Unknown"}
                    </div>
                </div>
            </div>
        );
    }

    // History mode: compact uptime bar view
    return (
        <div
            data-uptime-surface={isCard ? "" : undefined}
            className={cn(
                "group",
                isCard ? "h-full" : "py-4 first:pt-0 last:pb-0",
                className,
            )}
        >
            <div className="mb-2 flex items-center justify-between gap-4">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <StatusDot status={status} />
                    <h3 className="truncate font-medium text-foreground text-sm">
                        {name}
                    </h3>
                    {description && (
                        <Tooltip>
                            <TooltipTrigger
                                render={
                                    <button
                                        type="button"
                                        className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                        aria-label="More information"
                                    />
                                }
                            >
                                <FontAwesomeIcon
                                    icon={faCircleInfo}
                                    className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60"
                                />
                            </TooltipTrigger>
                            <TooltipContent>
                                <p className="max-w-xs text-sm">
                                    {description}
                                </p>
                            </TooltipContent>
                        </Tooltip>
                    )}
                </div>
                <div
                    className={cn(
                        "shrink-0 font-semibold text-xs",
                        statusConfig[status].color,
                    )}
                >
                    {uptimePercentage.toFixed(toFixed)}%
                </div>
            </div>

            <UptimeBar label={name} days={history} style={barStyle} />
        </div>
    );
}
