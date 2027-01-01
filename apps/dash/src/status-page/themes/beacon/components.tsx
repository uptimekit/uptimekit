import { faChevronRight } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import Link from "next/link";
import type { ReactNode } from "react";
import { LocalTime } from "@/status-page/components/local-time";
import { SubscribeForm } from "@/status-page/components/subscribe-form";
import { parseNavLinks } from "@/status-page/lib/nav-links";
import { buildPath } from "@/status-page/lib/route-utils";
import {
    getIncidentStatus,
    isIncidentOver,
} from "@/status-page/lib/status-event";
import { formatDuration } from "@/status-page/lib/uptime";
import { cn } from "@/status-page/lib/utils";
import { statusConfig } from "@/status-page/themes/status-config";
import type {
    Incident,
    StatusPageConfig,
    StatusType,
} from "@/status-page/themes/types";
import { Dither } from "./dither";
import { getLookCss, statusLabels } from "./look";
import {
    getAffectedNames,
    getStage,
    incidentStages,
    joinNames,
} from "./summary";
import "./style.css";

// maintenance_scheduled shares the outage orange in the older themes.
const statusText: Record<StatusType, string> = {
    operational: "text-status-operational",
    degraded: "text-status-degraded",
    partial_outage: "text-status-partial-outage",
    major_outage: "text-status-major-outage",
    maintenance: "text-status-maintenance",
    maintenance_scheduled: "text-status-maintenance",
    maintenance_completed: "text-status-operational",
    unknown: "text-muted-foreground",
};

const announcementText = {
    blue: "text-status-maintenance",
    green: "text-status-operational",
    amber: "text-status-degraded",
    red: "text-status-major-outage",
    neutral: "text-foreground",
    // Lime and teal are too light to read as text on white.
    accent: "text-primary *:text-foreground!",
};

const ditherStrength: Partial<Record<StatusType, number>> = {
    operational: 0.4,
    maintenance: 0.5,
    degraded: 0.68,
    partial_outage: 0.8,
    major_outage: 0.9,
};

/**
 * Links here never prefetch: incident pages are not cached, and a page full of
 * them would multiply the queries exactly when an outage brings visitors.
 */
export function BeaconShell({
    config,
    section,
    children,
}: {
    config: StatusPageConfig;
    section: "status" | "history";
    children: ReactNode;
}) {
    const { design } = config;
    const look = design.beacon;

    return (
        <>
            {/* The look only holds checked choices and numbers, never free text. */}
            <style>{getLookCss(look)}</style>
            <div className="mx-auto flex min-h-screen max-w-[1008px] flex-col px-3 pb-7 text-foreground text-sm sm:px-6">
                <TopBar config={config} section={section} />
                {look.announcement.trim() ? (
                    <aside
                        aria-label="Announcement"
                        className={cn(
                            "beacon-tint mb-5 rounded-lg px-4 py-3",
                            announcementText[look.announcementColor],
                        )}
                    >
                        <p className="whitespace-pre-line">
                            {look.announcement}
                        </p>
                    </aside>
                ) : null}
                <main className="flex-1 space-y-5">{children}</main>
                <footer className="mt-6 flex flex-wrap justify-between gap-x-6 gap-y-1 px-1 text-muted-foreground text-xs">
                    <span>
                        {look.footerText || "Times are in your time zone."}
                    </span>
                    <a
                        href="https://github.com/uptimekit/uptimekit"
                        rel="noopener"
                        className="hover:text-foreground"
                    >
                        Powered by UptimeKit
                    </a>
                </footer>
            </div>
        </>
    );
}

function TopBar({
    config,
    section,
}: {
    config: StatusPageConfig;
    section: "status" | "history";
}) {
    const { design, routeSlug } = config;
    const linkClassName =
        "rounded-lg px-3 py-2 text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:font-medium aria-[current=page]:text-foreground";
    const links = [
        ...parseNavLinks(design.beacon.navLinks),
        ...(design.websiteUrl
            ? [{ label: "Website", url: design.websiteUrl }]
            : []),
        ...(design.contactUrl
            ? [{ label: "Contact", url: design.contactUrl }]
            : []),
    ];

    return (
        <header className="flex flex-wrap items-center gap-x-4 gap-y-1 py-4">
            <Link
                prefetch={false}
                href={buildPath("/", routeSlug) as any}
                className="mr-auto flex min-w-0 items-center gap-2.5 font-semibold text-lg"
            >
                {design.logoUrl ? (
                    // biome-ignore lint/performance/noImgElement: logos are arbitrary external URLs
                    <img
                        src={design.logoUrl}
                        alt={config.name}
                        className="h-8 w-auto"
                    />
                ) : (
                    <span className="truncate">{config.name}</span>
                )}
            </Link>
            <SubscribeForm
                statusPageId={config.id}
                slug={routeSlug}
                variant="beacon"
                className="sm:order-last"
                allowEmailSubscriptions={design.allowSubscriptions}
            />
            <nav
                aria-label={config.name}
                className="-mx-3 flex w-full flex-wrap sm:mx-0 sm:w-auto"
            >
                <Link
                    prefetch={false}
                    href={buildPath("/", routeSlug) as any}
                    aria-current={section === "status" ? "page" : undefined}
                    className={linkClassName}
                >
                    Status
                </Link>
                <Link
                    prefetch={false}
                    href={buildPath("/updates", routeSlug) as any}
                    aria-current={section === "history" ? "page" : undefined}
                    className={linkClassName}
                >
                    History
                </Link>
                {links.map((link) => (
                    <a
                        key={link.url}
                        href={link.url}
                        rel="noopener"
                        className={linkClassName}
                    >
                        {link.label}
                    </a>
                ))}
            </nav>
        </header>
    );
}

export function Frame({
    title,
    aside,
    className,
    children,
}: {
    title?: string;
    aside?: ReactNode;
    className?: string;
    children: ReactNode;
}) {
    return (
        <section className={cn("beacon-frame", className)}>
            {title ? (
                <div className="flex items-center justify-between gap-4 px-4 py-3">
                    <h2 className="font-semibold">{title}</h2>
                    {aside ? (
                        <div className="text-muted-foreground text-xs">
                            {aside}
                        </div>
                    ) : null}
                </div>
            ) : null}
            {children}
        </section>
    );
}

export function StatusBadge({
    status,
    label = statusLabels[status],
    large = false,
}: {
    status: StatusType;
    label?: string;
    large?: boolean;
}) {
    return (
        <span
            className={cn(
                "beacon-tint inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-sm font-medium",
                large ? "h-6 px-2 text-sm" : "h-5 px-1.5 text-xs",
                statusText[status],
            )}
        >
            <FontAwesomeIcon
                icon={statusConfig[status].icon}
                className={large ? "size-3.5" : "size-3"}
            />
            <span>{label}</span>
        </span>
    );
}

export function StatusWell({ status }: { status: StatusType }) {
    return (
        <span
            className={cn(
                "beacon-tint grid size-9 shrink-0 place-items-center rounded-full",
                statusText[status],
            )}
        >
            <FontAwesomeIcon
                icon={statusConfig[status].icon}
                title={statusLabels[status]}
                className="size-4 text-base"
            />
        </span>
    );
}

/** The first thing on a page: the state as a sentence, and as a color. */
export function Hero({
    status,
    badge,
    title,
    detail,
    live,
    backdrop,
}: {
    status: StatusType;
    badge: ReactNode;
    title: string;
    detail?: string;
    live: boolean;
    backdrop: "dither" | "plain";
}) {
    const hasDither = backdrop === "dither" && status !== "unknown";

    return (
        <div
            className={cn(
                "beacon-panel relative isolate overflow-hidden px-4.5 py-5 sm:p-7",
                hasDither && "pt-26 sm:pt-7",
            )}
        >
            {hasDither ? (
                <Dither
                    strength={ditherStrength[status] ?? 0.4}
                    live={live}
                    className={cn(
                        "absolute top-0 right-0 -z-10 h-24 w-full sm:h-full sm:w-[42%]",
                        statusText[status],
                    )}
                />
            ) : null}
            <div className={hasDither ? "sm:max-w-[58%]" : "max-w-2xl"}>
                {badge}
                <h1 className="mt-3.5 mb-2 text-balance font-semibold text-[28px] leading-[1.2] tracking-tight sm:text-[34px]">
                    {title}
                </h1>
                {detail ? (
                    <p className="text-pretty text-base text-muted-foreground">
                        {detail}
                    </p>
                ) : null}
            </div>
        </div>
    );
}

export function Stages({
    incident,
    status,
}: {
    incident: Incident;
    status: StatusType;
}) {
    const current = getStage(incident);
    if (current < 0) return null;

    return (
        <ol className={cn("mt-4 grid grid-cols-4 gap-1", statusText[status])}>
            {incidentStages.map((stage, index) => (
                <li
                    key={stage}
                    aria-current={index === current ? "step" : undefined}
                    className="group"
                >
                    <span
                        className={cn(
                            "mb-2 block h-1.5 rounded-full",
                            index <= current
                                ? "bg-current"
                                : "bg-foreground/12",
                        )}
                    />
                    <span className="truncate text-muted-foreground text-xs capitalize group-aria-[current=step]:font-medium group-aria-[current=step]:text-foreground">
                        {stage}
                    </span>
                </li>
            ))}
        </ol>
    );
}

/** From start to end. Zero for maintenance that was called off before it began. */
export function getDuration({ startedAt, endedAt }: Incident) {
    const ended = new Date(endedAt ?? startedAt).getTime();
    return formatDuration(Math.max(0, ended - new Date(startedAt).getTime()));
}

export function getDurationBadge(incident: Incident, now: Date | string) {
    const status = getIncidentStatus(incident);
    if (status === "maintenance") return statusLabels.maintenance;
    const elapsed =
        new Date(now).getTime() - new Date(incident.startedAt).getTime();
    return `${statusLabels[status]} for ${formatDuration(Math.max(0, elapsed))}`;
}

/** One event as a row that opens its page. */
export function EventRow({
    incident,
    aside,
}: {
    incident: Incident;
    aside: ReactNode;
}) {
    const names = getAffectedNames(incident);

    return (
        <Link
            prefetch={false}
            href={incident.detailsLink as any}
            className="group flex items-center gap-3 px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
            <StatusWell status={getIncidentStatus(incident)} />
            <span className="min-w-0 flex-1 items-center gap-4 sm:flex">
                <span className="block min-w-0 flex-1">
                    <span className="block font-medium underline-offset-4 group-hover:underline">
                        {incident.title}
                    </span>
                    {names.length > 0 ? (
                        <span className="block text-muted-foreground text-xs">
                            {joinNames(names)}
                        </span>
                    ) : null}
                </span>
                <span className="block shrink-0 text-muted-foreground text-xs tabular-nums sm:text-right">
                    {aside}
                </span>
            </span>
            <FontAwesomeIcon
                icon={faChevronRight}
                className="size-2.5 shrink-0 text-[10px] text-muted-foreground"
            />
        </Link>
    );
}

/** How long an event took, or since when it has been going. */
export function EventTiming({ incident }: { incident: Incident }) {
    if (!isIncidentOver(incident)) {
        return (
            <>
                since <LocalTime value={incident.startedAt} />
            </>
        );
    }

    return (
        <>
            <LocalTime value={incident.startedAt} />
            {incident.endedAt ? (
                <span className="ml-1.5 sm:ml-0 sm:block">
                    {getDuration(incident)}
                </span>
            ) : null}
        </>
    );
}
