import { LocalTime } from "@/status-page/components/local-time";
import {
    getIncidentStatus,
    getWrittenUpdates,
    isIncidentOver,
} from "@/status-page/lib/status-event";
import { cn } from "@/status-page/lib/utils";
import { statusConfig } from "@/status-page/themes/status-config";
import type {
    Incident,
    ThemeIncidentDetailProps,
} from "@/status-page/themes/types";
import {
    BeaconShell,
    EventRow,
    EventTiming,
    Frame,
    getDuration,
    Hero,
    Stages,
    StatusBadge,
} from "./components";
import { statusLabels } from "./look";
import { getAffectedNames, getStage, joinNames, sortByImpact } from "./summary";

function getBadgeLabel(incident: Incident): string {
    const status = getIncidentStatus(incident);
    if (!isIncidentOver(incident)) return statusLabels[status];
    if (!incident.endedAt) return "Resolved";

    const lasted = getDuration(incident);
    return incident.severity === "maintenance"
        ? `Finished after ${lasted}`
        : `Resolved after ${lasted}`;
}

function Facts({ incident }: { incident: Incident }) {
    const isMaintenance = incident.severity === "maintenance";
    const facts = [
        ["Started", <LocalTime key="start" value={incident.startedAt} />],
        incident.endedAt
            ? [
                  isIncidentOver(incident) ? "Ended" : "Planned end",
                  <LocalTime key="end" value={incident.endedAt} />,
              ]
            : ["Ended", "Not yet"],
        ["Stage", incident.status.replaceAll("_", " ")],
    ];

    return (
        <dl className="beacon-panel grid divide-border max-sm:divide-y sm:grid-cols-3 sm:divide-x">
            {facts.map(([label, value]) => (
                <div key={String(label)} className="px-4.5 py-3">
                    <dt className="text-muted-foreground text-xs">
                        {label === "Started" && isMaintenance ? "Start" : label}
                    </dt>
                    <dd className="mt-0.5 first-letter:uppercase">{value}</dd>
                </div>
            ))}
        </dl>
    );
}

export default function BeaconIncidentDetail({
    data,
}: ThemeIncidentDetailProps) {
    const { config, incident, activeIssues } = data;
    const isOver = isIncidentOver(incident);
    const status = getIncidentStatus(incident);
    const shownStatus = isOver ? "operational" : status;
    const names = getAffectedNames(incident);
    const updates = getWrittenUpdates(incident);
    const others = sortByImpact(activeIssues).filter(
        ({ id }) => id !== incident.id,
    );

    return (
        <BeaconShell config={config} section="history">
            <Frame>
                <Hero
                    status={
                        shownStatus === "maintenance_scheduled"
                            ? "maintenance"
                            : shownStatus
                    }
                    title={incident.title}
                    detail={
                        names.length > 0
                            ? `Affects ${joinNames(names)}.`
                            : undefined
                    }
                    live={!isOver && status !== "maintenance_scheduled"}
                    backdrop={config.design.beacon.backdrop}
                    badge={
                        <StatusBadge
                            large
                            status={shownStatus}
                            label={getBadgeLabel(incident)}
                        />
                    }
                />
                <Facts incident={incident} />
            </Frame>

            <Frame title="Updates">
                <div className="beacon-panel px-4 pt-5 pb-1 sm:px-5">
                    {incident.description ? (
                        <p className="mb-5 max-w-[64ch] whitespace-pre-line text-pretty text-base">
                            {incident.description}
                        </p>
                    ) : null}
                    {getStage(incident) < 0 ? null : (
                        <div className="mb-6">
                            <Stages incident={incident} status={shownStatus} />
                        </div>
                    )}
                    <ol>
                        {updates.map((activity, index) => (
                            <li
                                key={activity.id}
                                className="relative flex gap-4 pb-6 not-last:before:absolute not-last:before:top-5 not-last:before:-bottom-1 not-last:before:left-[4.5px] not-last:before:w-px not-last:before:bg-input"
                            >
                                <span
                                    aria-hidden="true"
                                    className={cn(
                                        "mt-[3px] size-2.5 shrink-0 rounded-full",
                                        index === 0
                                            ? statusConfig[shownStatus].bgColor
                                            : "bg-input",
                                    )}
                                />
                                <div className="max-w-[64ch]">
                                    <p className="text-muted-foreground text-xs">
                                        <LocalTime value={activity.createdAt} />
                                    </p>
                                    <p className="mt-0.5 whitespace-pre-line text-pretty">
                                        {activity.message}
                                    </p>
                                </div>
                            </li>
                        ))}
                    </ol>
                    {updates.length === 0 && !incident.description ? (
                        <p className="pb-4 text-muted-foreground">
                            No updates yet.
                        </p>
                    ) : null}
                </div>
            </Frame>

            {others.length > 0 ? (
                <Frame title="Also happening now">
                    <div className="beacon-panel divide-y divide-border">
                        {others.map((other) => (
                            <EventRow
                                key={other.id}
                                incident={other}
                                aside={<EventTiming incident={other} />}
                            />
                        ))}
                    </div>
                </Frame>
            ) : null}
        </BeaconShell>
    );
}
