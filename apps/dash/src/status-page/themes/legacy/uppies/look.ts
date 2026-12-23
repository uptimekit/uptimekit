import { formatTooltipDate } from "@/status-page/lib/uptime";
import type { StatusType, UptimeDay } from "@/status-page/themes/types";

export type UppiesIcon = "check" | "warning" | "cross" | "wrench" | "dash";

interface StatusView {
    state: "ok" | "warn" | "down" | "none";
    word: string;
    banner: string;
    icon: UppiesIcon;
    day: "ok" | "warn" | "down" | "maint" | "none";
}

// Uppies' own words, lowercase on purpose.
export const statusViews: Record<StatusType, StatusView> = {
    operational: {
        state: "ok",
        word: "operational",
        banner: "everything is up.",
        icon: "check",
        day: "ok",
    },
    degraded: {
        state: "warn",
        word: "degraded",
        banner: "we're looking into a problem.",
        icon: "warning",
        day: "warn",
    },
    partial_outage: {
        state: "down",
        word: "partial outage",
        banner: "some things are down.",
        icon: "cross",
        day: "warn",
    },
    major_outage: {
        state: "down",
        word: "down",
        banner: "some things are down.",
        icon: "cross",
        day: "down",
    },
    maintenance: {
        state: "none",
        word: "under maintenance",
        banner: "planned maintenance is under way.",
        icon: "wrench",
        day: "maint",
    },
    maintenance_scheduled: {
        state: "none",
        word: "maintenance planned",
        banner: "planned maintenance is coming up.",
        icon: "wrench",
        day: "maint",
    },
    maintenance_completed: {
        state: "ok",
        word: "operational",
        banner: "everything is up.",
        icon: "check",
        day: "ok",
    },
    unknown: {
        state: "none",
        word: "waiting for the first check",
        banner: "waiting for the first checks.",
        icon: "dash",
        day: "none",
    },
};

export function dayTip(day: UptimeDay, digits: number): string {
    const date = formatTooltipDate(day.date);
    if (day.status === "unknown") {
        return `${date}: no data`;
    }
    return `${date}: ${day.uptime.toFixed(digits)}% up`;
}
