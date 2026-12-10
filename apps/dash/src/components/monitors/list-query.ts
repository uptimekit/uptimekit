import { parseAsBoolean, parseAsString, parseAsStringEnum } from "nuqs/server";

// Monitors load on one page (no pagination) so a group's members never split
// across pages; beyond this the table shows a "first N of M" notice, not silence.
export const MONITOR_LIST_LIMIT = 1000;
export const MONITOR_STATUS_FILTERS = [
    "up",
    "down",
    "degraded",
    "maintenance",
] as const;
export const MONITOR_TYPE_FILTERS = [
    "http",
    "ping",
    "tcp",
    "dns",
    "keyword",
] as const;

/** URL filters for the monitors table, shared with the server prefetch. */
export const monitorListSearchParams = {
    search: parseAsString.withDefault(""),
    active: parseAsBoolean,
    type: parseAsStringEnum([...MONITOR_TYPE_FILTERS]),
    status: parseAsStringEnum([...MONITOR_STATUS_FILTERS]),
    groupId: parseAsString,
    tagId: parseAsString,
};

export function getMonitorsListInput(filters: {
    search: string;
    active: boolean | null;
    type: (typeof MONITOR_TYPE_FILTERS)[number] | null;
    status: (typeof MONITOR_STATUS_FILTERS)[number] | null;
    groupId: string | null;
    tagId: string | null;
}) {
    return {
        q: filters.search || undefined,
        active: filters.active ?? undefined,
        type: filters.type ?? undefined,
        status: filters.status ?? undefined,
        groupId: filters.groupId ?? undefined,
        tagId: filters.tagId ?? undefined,
        limit: MONITOR_LIST_LIMIT,
        offset: 0,
    };
}
