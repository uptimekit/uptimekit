import { faChevronDown } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { UptimeBars } from "@/status-page/components/uptime-bars";
import { getSectionStatus } from "@/status-page/lib/section-status";
import { cn } from "@/status-page/lib/utils";
import type {
    GroupedMonitors,
    Monitor,
    NormalizedStatusPageDesign,
} from "@/status-page/themes/types";
import { Frame, StatusBadge } from "./components";

const legend = [
    ["Operational", "bg-status-operational"],
    ["Degraded", "bg-status-degraded"],
    ["Partial outage", "bg-status-partial-outage"],
    ["Outage", "bg-status-major-outage"],
    ["Maintenance", "bg-status-maintenance"],
];

function ServiceRow({
    monitor,
    design,
}: {
    monitor: Monitor;
    design: NormalizedStatusPageDesign;
}) {
    const hasHistory = monitor.displayStyle === "history";

    return (
        <li className="beacon-service">
            <div className="flex items-center gap-2">
                <h3 className="min-w-0 truncate font-medium">{monitor.name}</h3>
                {monitor.currentStatus !== "operational" || !hasHistory ? (
                    <StatusBadge status={monitor.currentStatus} />
                ) : null}
                {hasHistory && design.beacon.showUptime ? (
                    <span className="ml-auto text-muted-foreground tabular-nums">
                        {monitor.avgUptime.toFixed(design.percentDigits)}%
                    </span>
                ) : null}
            </div>
            {monitor.description ? (
                <p className="text-muted-foreground text-xs">
                    {monitor.description}
                </p>
            ) : null}
            {hasHistory ? (
                <div className="mt-2">
                    <UptimeBars
                        label={monitor.name}
                        days={monitor.history}
                        style={design.barStyle}
                        className="h-8 gap-px sm:gap-[3px]"
                    />
                </div>
            ) : null}
        </li>
    );
}

function ServiceGroup({
    group,
    monitors,
    design,
}: GroupedMonitors & { design: NormalizedStatusPageDesign }) {
    const list = (
        <ul className="space-y-4.5">
            {monitors.map((monitor) => (
                <ServiceRow
                    key={monitor.id}
                    monitor={monitor}
                    design={design}
                />
            ))}
        </ul>
    );
    const panel = "beacon-panel px-4 pt-3.5 pb-4.5";

    if (!group) {
        return (
            <div data-uptime-surface="" className={panel}>
                {list}
            </div>
        );
    }

    if (!group.collapsible) {
        return (
            <div data-uptime-surface="" className={panel}>
                <p className="beacon-group mb-2 text-muted-foreground text-xs">
                    {group.name}
                </p>
                {list}
            </div>
        );
    }

    return (
        <details
            data-uptime-surface=""
            open={!group.defaultCollapsed}
            className={cn(panel, "group/section not-open:py-3")}
        >
            <summary className="beacon-group flex cursor-pointer list-none items-center gap-2 text-muted-foreground text-xs group-open/section:mb-2 [&::-webkit-details-marker]:hidden">
                {group.name}
                <span className="ml-auto group-open/section:hidden">
                    <StatusBadge status={getSectionStatus(monitors)} />
                </span>
                <FontAwesomeIcon
                    icon={faChevronDown}
                    className="size-2.5 text-[10px] transition-transform group-open/section:ml-auto group-open/section:rotate-180 motion-reduce:transition-none"
                />
            </summary>
            {list}
        </details>
    );
}

export function Services({
    monitorGroups,
    design,
}: {
    monitorGroups: GroupedMonitors[];
    design: NormalizedStatusPageDesign;
}) {
    const groups = monitorGroups.filter((group) => group.monitors.length > 0);

    return (
        <Frame
            title="Services"
            aside={`Last ${design.barDays} days`}
            className="beacon-services"
        >
            {groups.length > 0 ? (
                groups.map((group) => (
                    <ServiceGroup
                        key={group.group?.id ?? "ungrouped"}
                        {...group}
                        design={design}
                    />
                ))
            ) : (
                <p className="beacon-panel px-4 py-8 text-center text-muted-foreground">
                    No services on this page yet.
                </p>
            )}
            <ul className="flex flex-wrap gap-x-4 gap-y-1 px-4 py-2.5 text-muted-foreground text-xs">
                {legend.map(([label, color]) => (
                    <li key={label} className="flex items-center gap-1.5">
                        <span
                            className={cn("h-3.5 w-[7px] rounded-[2px]", color)}
                        />
                        {label}
                    </li>
                ))}
            </ul>
        </Frame>
    );
}
