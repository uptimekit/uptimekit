import { faChevronRight, faLock } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import Link from "next/link";
import { LocalTime } from "@/status-page/components/local-time";
import { buildPath } from "@/status-page/lib/route-utils";
import {
    getWrittenUpdates,
    maintenanceToIncident,
} from "@/status-page/lib/status-event";
import type {
    Incident,
    LinkedStatusPage,
    ThemePageProps,
} from "@/status-page/themes/types";
import {
    BeaconShell,
    EventRow,
    EventTiming,
    Frame,
    getDurationBadge,
    Hero,
    Stages,
    StatusBadge,
} from "./components";
import { statusLabels } from "./look";
import { Services } from "./services";
import { summarizePage } from "./summary";

const MAX_PAST_INCIDENTS = 5;

function LatestUpdate({ incident }: { incident: Incident }) {
    const updates = getWrittenUpdates(incident);
    const [latest] = updates;
    const count = updates.length;
    const text = latest?.message ?? incident.description;

    return (
        <div className="flex flex-col items-start gap-x-6 gap-y-3 sm:flex-row sm:justify-between">
            <div className="max-w-[64ch]">
                <p className="mb-1 text-muted-foreground text-xs">
                    {latest ? "Latest update, " : "Started "}
                    <LocalTime
                        value={latest?.createdAt ?? incident.startedAt}
                    />
                </p>
                {text ? (
                    <p className="whitespace-pre-line text-pretty text-base">
                        {text}
                    </p>
                ) : null}
            </div>
            <Link
                prefetch={false}
                href={incident.detailsLink as any}
                className="inline-flex h-8 shrink-0 items-center gap-2 rounded-lg border border-input px-3 font-medium transition-colors hover:bg-accent"
            >
                {count > 1 ? `All ${count} updates` : "Details"}
                <FontAwesomeIcon
                    icon={faChevronRight}
                    className="size-2.5 text-[10px]"
                />
            </Link>
        </div>
    );
}

function LinkedPages({ pages }: { pages: LinkedStatusPage[] }) {
    return (
        <Frame title="Other status pages">
            <ul className="beacon-panel divide-y divide-border">
                {pages.map((page) => (
                    <li key={page.id}>
                        <a
                            href={page.url}
                            className="flex items-center justify-between gap-3 px-4 py-3 font-medium underline-offset-4 hover:underline"
                        >
                            <span className="min-w-0 truncate">
                                {page.name}
                            </span>
                            {page.status ? (
                                <StatusBadge status={page.status} />
                            ) : (
                                <FontAwesomeIcon
                                    icon={faLock}
                                    title="Password protected"
                                    className="size-3 text-muted-foreground text-xs"
                                />
                            )}
                        </a>
                    </li>
                ))}
            </ul>
        </Frame>
    );
}

export default function BeaconTheme({ data }: ThemePageProps) {
    const { config, scheduledMaintenances, pastIncidents, linkedPages } = data;
    const { design } = config;
    const { status, title, detail, incident, others } = summarizePage(data);
    const past = design.beacon.showPastIncidents
        ? Object.values(pastIncidents).flat().slice(0, MAX_PAST_INCIDENTS)
        : [];
    const hasSide =
        scheduledMaintenances.length > 0 || Boolean(linkedPages?.length);

    return (
        <BeaconShell config={config} section="status">
            {design.beacon.tagline ? (
                <p className="px-1 text-muted-foreground">
                    {design.beacon.tagline}
                </p>
            ) : null}
            <Frame>
                <Hero
                    status={status}
                    title={title}
                    detail={detail}
                    live={Boolean(incident)}
                    backdrop={design.beacon.backdrop}
                    badge={
                        <StatusBadge
                            large
                            status={status}
                            label={
                                incident
                                    ? getDurationBadge(
                                          incident,
                                          data.lastUpdated,
                                      )
                                    : statusLabels[status]
                            }
                        />
                    }
                />
                {incident ? (
                    <div className="beacon-panel px-4.5 py-4 sm:px-7">
                        <LatestUpdate incident={incident} />
                        <Stages incident={incident} status={status} />
                    </div>
                ) : null}
                {others.length > 0 ? (
                    <div className="beacon-panel divide-y divide-border">
                        {others.map((other) => (
                            <EventRow
                                key={other.id}
                                incident={other}
                                aside={<EventTiming incident={other} />}
                            />
                        ))}
                    </div>
                ) : null}
            </Frame>

            <Services monitorGroups={data.monitorGroups} design={design} />

            <div className="grid items-start gap-5 md:grid-cols-5">
                {design.beacon.showPastIncidents ? (
                    <Frame
                        title="Past incidents"
                        className={hasSide ? "md:col-span-3" : "md:col-span-5"}
                        aside={
                            <Link
                                prefetch={false}
                                href={
                                    buildPath(
                                        "/updates",
                                        config.routeSlug,
                                    ) as any
                                }
                                className="hover:text-foreground"
                            >
                                Full history
                            </Link>
                        }
                    >
                        <div className="beacon-panel divide-y divide-border">
                            {past.length > 0 ? (
                                past.map((event) => (
                                    <EventRow
                                        key={event.id}
                                        incident={event}
                                        aside={<EventTiming incident={event} />}
                                    />
                                ))
                            ) : (
                                <p className="px-4 py-6 text-muted-foreground">
                                    No recent incidents.
                                </p>
                            )}
                        </div>
                    </Frame>
                ) : null}
                {hasSide ? (
                    <div
                        className={
                            design.beacon.showPastIncidents
                                ? "space-y-5 md:col-span-2"
                                : "space-y-5 md:col-span-5"
                        }
                    >
                        {scheduledMaintenances.length > 0 ? (
                            <Frame title="Planned maintenance">
                                <div className="beacon-panel divide-y divide-border">
                                    {scheduledMaintenances.map((item) => (
                                        <EventRow
                                            key={item.id}
                                            incident={maintenanceToIncident(
                                                item,
                                            )}
                                            aside={
                                                <LocalTime
                                                    value={item.startAt}
                                                />
                                            }
                                        />
                                    ))}
                                </div>
                            </Frame>
                        ) : null}
                        {linkedPages?.length ? (
                            <LinkedPages pages={linkedPages} />
                        ) : null}
                    </div>
                ) : null}
            </div>
        </BeaconShell>
    );
}
