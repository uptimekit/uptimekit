/** biome-ignore-all lint/style/noNonNullAssertion: shhhh */
import { ORPCError } from "@orpc/server";
import { db, timeseries } from "@uptimekit/db";
import {
    incident,
    incidentActivity,
    incidentMonitor,
} from "@uptimekit/db/schema/incidents";
import {
    integrationConfig,
    monitorNotification,
} from "@uptimekit/db/schema/integrations";
import { monitor, monitorGroup } from "@uptimekit/db/schema/monitors";
import { statusPageMonitor } from "@uptimekit/db/schema/status-pages";
import { monitorTag, tag } from "@uptimekit/db/schema/tags";
import { worker } from "@uptimekit/db/schema/workers";
import {
    and,
    asc,
    desc,
    eq,
    gte,
    ilike,
    inArray,
    isNull,
    lte,
    ne,
    notExists,
    or,
    sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { protectedProcedure, writeProcedure } from "../index";
import { getAuditUserId } from "../lib/audit-user";
import { calculateAvailabilityStats } from "../lib/availability";
import { insertMonitor } from "../lib/insert-monitor";
import { monitorConfigSchema } from "../lib/monitor-config";
import { lockMonitor } from "../lib/monitor-lock";
import {
    compareByProblem,
    getAggregateMonitorStatusesForMonitors,
    getAggregateMonitorStatusForMonitor,
} from "../lib/monitor-status";
import {
    monitorTimingSchema,
    withMonitorTimingRelations,
} from "../lib/monitor-timing";
import {
    enforceMonitorQuotaOrThrow,
    getOrganizationQuotaState,
} from "../lib/organization-limits";
import {
    assertSafePublicHttpUrl,
    fetchPublicHttpUrl,
    UnsafePublicHttpUrlError,
} from "../lib/safe-url";
import { invalidateMonitorEventMetadataCache } from "../pkg/worker/monitor-event-cache";

const RESPONSE_TIME_RANGE_VALUES = [
    "3h",
    "24h",
    "7d",
    "30d",
    "3mo",
    "6mo",
    "1y",
    "all",
] as const;
const responseTimeRangeSchema = z.enum(RESPONSE_TIME_RANGE_VALUES);
type ResponseTimeRange = (typeof RESPONSE_TIME_RANGE_VALUES)[number];
const RESPONSE_TIME_QUANTILE_VALUES = ["p50", "p90", "p99"] as const;
const responseTimeQuantileSchema = z.enum(RESPONSE_TIME_QUANTILE_VALUES);
type ResponseTimeQuantile = (typeof RESPONSE_TIME_QUANTILE_VALUES)[number];

const MONITOR_TYPES = [
    "http",
    "http-json",
    "tcp",
    "ping",
    "dns",
    "keyword",
    "instatus",
] as const;
const incidentQuorumSchema = z.enum(["all", "majority", "any"]);
const URL_MONITOR_TYPES = new Set(["http", "http-json", "keyword", "instatus"]);
const EXTERNAL_COMPONENTS_CACHE_TTL_MS = 60_000;
const EXTERNAL_COMPONENTS_CACHE_MAX_ENTRIES = 64;
const EXTERNAL_COMPONENTS_MAX_BODY_BYTES = 1024 * 1024;

interface InstatusComponentResponse {
    components?: Array<{
        id?: unknown;
        name?: unknown;
        description?: unknown;
        status?: unknown;
        group?: {
            id?: unknown;
            name?: unknown;
            description?: unknown;
        } | null;
    }>;
}

export interface ExternalComponentOption {
    id: string;
    name: string;
    description: string;
    status: string;
    group: {
        id: string;
        name: string;
        description: string;
    } | null;
}

let externalComponentsCache:
    | Map<string, { expiresAt: number; components: ExternalComponentOption[] }>
    | undefined;

function isHttpUrl(value: unknown) {
    if (typeof value !== "string") {
        return false;
    }

    try {
        const url = new URL(value);
        return url.protocol === "http:" || url.protocol === "https:";
    } catch {
        return false;
    }
}

function assertSafeMonitorUrlConfig(
    type: string,
    config: Record<string, unknown>,
) {
    if (!URL_MONITOR_TYPES.has(type)) {
        return;
    }

    if (!isHttpUrl(config.url)) {
        throw new ORPCError("BAD_REQUEST", {
            message: "Monitor URL must use HTTP or HTTPS.",
        });
    }
}

function assertExternalMonitorConfig(
    type: string,
    config: Record<string, unknown>,
) {
    if (type !== "instatus") {
        return;
    }

    if (
        typeof config.componentId !== "string" ||
        config.componentId.trim().length === 0
    ) {
        throw new ORPCError("BAD_REQUEST", {
            message: "Select a status component for this external monitor.",
        });
    }
}

async function assertSafeExternalMonitorUrlConfig(
    type: string,
    config: Record<string, unknown>,
) {
    if (type !== "instatus" || typeof config.url !== "string") {
        return;
    }

    await assertSafeExternalStatusPageUrl(config.url);
}

async function assertSafeExternalStatusPageUrl(statusPageUrl: string) {
    try {
        await assertSafePublicHttpUrl(statusPageUrl, {
            label: "Status page URL",
        });
    } catch (error) {
        throw new ORPCError("BAD_REQUEST", {
            message:
                error instanceof Error
                    ? error.message
                    : "Status page URL must target a public HTTP or HTTPS address.",
        });
    }
}

function hasRequiredWorkers(input: { type: string; workerIds: string[] }) {
    return input.type === "instatus" || input.workerIds.length > 0;
}

function getInstatusComponentsUrl(statusPageUrl: string) {
    const url = new URL(statusPageUrl);
    url.pathname = "/v3/components.json";
    url.search = "";
    url.hash = "";

    return url.toString();
}

function toExternalComponentOption(
    component: NonNullable<InstatusComponentResponse["components"]>[number],
): ExternalComponentOption | null {
    if (
        typeof component.id !== "string" ||
        typeof component.name !== "string"
    ) {
        return null;
    }

    const group =
        component.group &&
        typeof component.group.id === "string" &&
        typeof component.group.name === "string"
            ? {
                  id: component.group.id,
                  name: component.group.name,
                  description:
                      typeof component.group.description === "string"
                          ? component.group.description
                          : "",
              }
            : null;

    return {
        id: component.id,
        name: component.name,
        description:
            typeof component.description === "string"
                ? component.description
                : "",
        status:
            typeof component.status === "string" ? component.status : "UNKNOWN",
        group,
    };
}

async function listInstatusComponents(statusPageUrl: string) {
    await assertSafeExternalStatusPageUrl(statusPageUrl);

    const componentsUrl = getInstatusComponentsUrl(statusPageUrl);
    const now = Date.now();

    if (externalComponentsCache) {
        for (const [url, entry] of externalComponentsCache) {
            if (entry.expiresAt <= now) {
                externalComponentsCache.delete(url);
            }
        }
    }

    const cached = externalComponentsCache?.get(componentsUrl);
    if (cached && cached.expiresAt > now) {
        return cached.components;
    }

    let response: Awaited<ReturnType<typeof fetchPublicHttpUrl>>;
    try {
        response = await fetchPublicHttpUrl(componentsUrl, {
            headers: {
                Accept: "application/json",
            },
            label: "Status page URL",
            maxBodyBytes: EXTERNAL_COMPONENTS_MAX_BODY_BYTES,
            timeoutMs: 10_000,
        });
    } catch (error) {
        if (error instanceof UnsafePublicHttpUrlError) {
            throw new ORPCError("BAD_REQUEST", {
                message: error.message,
            });
        }

        throw new ORPCError("BAD_GATEWAY", {
            message:
                error instanceof Error
                    ? error.message
                    : "Failed to fetch status components.",
        });
    }

    if (!response.ok) {
        throw new ORPCError("BAD_GATEWAY", {
            message: `Failed to fetch status components (${response.status}).`,
        });
    }

    let payload: InstatusComponentResponse;
    try {
        payload = JSON.parse(response.body) as InstatusComponentResponse;
    } catch {
        throw new ORPCError("BAD_GATEWAY", {
            message: "Status components response was not valid JSON.",
        });
    }
    const components = (payload.components ?? [])
        .map(toExternalComponentOption)
        .filter((component) => component !== null)
        .sort((a, b) => {
            const groupCompare = (a.group?.name ?? "").localeCompare(
                b.group?.name ?? "",
            );
            return (
                groupCompare ||
                a.name.localeCompare(b.name) ||
                a.id.localeCompare(b.id)
            );
        });

    externalComponentsCache ??= new Map();
    externalComponentsCache.delete(componentsUrl);
    externalComponentsCache.set(componentsUrl, {
        expiresAt: now + EXTERNAL_COMPONENTS_CACHE_TTL_MS,
        components,
    });

    while (
        externalComponentsCache.size > EXTERNAL_COMPONENTS_CACHE_MAX_ENTRIES
    ) {
        const oldestUrl = externalComponentsCache.keys().next().value;
        if (oldestUrl === undefined) {
            break;
        }
        externalComponentsCache.delete(oldestUrl);
    }

    return components;
}

function getResponseTimeRangeStart(
    range: ResponseTimeRange,
    allTimeStartDate?: Date,
) {
    const startDate = new Date();

    switch (range) {
        case "3h":
            startDate.setHours(startDate.getHours() - 3);
            return startDate;
        case "24h":
            startDate.setHours(startDate.getHours() - 24);
            return startDate;
        case "7d":
            startDate.setDate(startDate.getDate() - 7);
            return startDate;
        case "30d":
            startDate.setDate(startDate.getDate() - 30);
            return startDate;
        case "3mo":
            startDate.setMonth(startDate.getMonth() - 3);
            return startDate;
        case "6mo":
            startDate.setMonth(startDate.getMonth() - 6);
            return startDate;
        case "1y":
            startDate.setFullYear(startDate.getFullYear() - 1);
            return startDate;
        case "all":
            return allTimeStartDate ? new Date(allTimeStartDate) : new Date(0);
    }

    return startDate;
}

function getResponseTimeQuantileRatio(quantile: ResponseTimeQuantile) {
    switch (quantile) {
        case "p90":
            return 0.9;
        case "p99":
            return 0.99;
        default:
            return 0.5;
    }
}

async function withTimeSeriesFallback<T>(
    operation: string,
    fallback: T,
    action: () => Promise<T>,
) {
    try {
        return await action();
    } catch (error) {
        console.error(
            `[monitors.${operation}] Failed to load time-series data`,
            error,
        );
        return fallback;
    }
}

async function getWorkersForMonitorAssignments(input: {
    workerIds?: string[] | null;
    locations?: string[] | null;
    options?: { activeOnly?: boolean; requireAll?: boolean };
}) {
    const workerIds = input.workerIds ?? [];
    const locations = input.locations ?? [];
    if (workerIds.length === 0 && locations.length === 0) {
        return [];
    }

    const activeOnly = input.options?.activeOnly ?? false;
    const requireAll = input.options?.requireAll ?? false;

    if (workerIds.length > 0) {
        const uniqueWorkerIds = [...new Set(workerIds)];
        const workers = await db
            .select({
                id: worker.id,
                name: worker.name,
                location: worker.location,
            })
            .from(worker)
            .where(
                activeOnly
                    ? and(
                          inArray(worker.id, uniqueWorkerIds),
                          eq(worker.active, true),
                      )
                    : inArray(worker.id, uniqueWorkerIds),
            );

        if (requireAll && workers.length !== uniqueWorkerIds.length) {
            throw new ORPCError("BAD_REQUEST", {
                message:
                    "One or more selected workers are missing or inactive.",
            });
        }

        const workersById = new Map(
            workers.map((workerRecord) => [workerRecord.id, workerRecord]),
        );

        return uniqueWorkerIds
            .map((workerId) => workersById.get(workerId))
            .filter((workerRecord) => workerRecord !== undefined);
    }

    const uniqueLocations = [...new Set(locations)];
    const workers = await db
        .select({
            id: worker.id,
            name: worker.name,
            location: worker.location,
        })
        .from(worker)
        .where(
            activeOnly
                ? and(
                      inArray(worker.location, uniqueLocations),
                      eq(worker.active, true),
                  )
                : inArray(worker.location, uniqueLocations),
        );

    if (requireAll && workers.length !== uniqueLocations.length) {
        throw new ORPCError("BAD_REQUEST", {
            message: "One or more selected workers are missing or inactive.",
        });
    }

    return workers;
}

async function getDefaultNotificationIds(organizationId: string) {
    const defaults = await db
        .select({ id: integrationConfig.id })
        .from(integrationConfig)
        .where(
            and(
                eq(integrationConfig.organizationId, organizationId),
                eq(integrationConfig.active, true),
                eq(integrationConfig.isDefault, true),
            ),
        );

    return defaults.map((item) => item.id);
}

async function assertNotificationIdsForOrganization(input: {
    organizationId: string;
    notificationIds: string[];
}) {
    const uniqueNotificationIds = [...new Set(input.notificationIds)];

    if (uniqueNotificationIds.length === 0) {
        return [];
    }

    const matchingNotifications = await db
        .select({ id: integrationConfig.id })
        .from(integrationConfig)
        .where(
            and(
                eq(integrationConfig.organizationId, input.organizationId),
                inArray(integrationConfig.id, uniqueNotificationIds),
            ),
        );

    if (matchingNotifications.length !== uniqueNotificationIds.length) {
        throw new ORPCError("BAD_REQUEST", {
            message: "One or more selected notifications are missing.",
        });
    }

    return uniqueNotificationIds;
}

async function resolveNotificationIdsForCreate(input: {
    organizationId: string;
    notificationIds?: string[];
}) {
    if (input.notificationIds === undefined) {
        return getDefaultNotificationIds(input.organizationId);
    }

    return assertNotificationIdsForOrganization({
        organizationId: input.organizationId,
        notificationIds: input.notificationIds,
    });
}

async function assertGroupForOrganization(input: {
    groupId: string;
    organizationId: string;
}) {
    const group = await db.query.monitorGroup.findFirst({
        where: eq(monitorGroup.id, input.groupId),
    });

    if (!group || group.organizationId !== input.organizationId) {
        throw new ORPCError("BAD_REQUEST", {
            message: "The selected group does not exist.",
        });
    }

    return group;
}

async function getOrganizationGroups(organizationId: string) {
    return db
        .select({ id: monitorGroup.id, parentId: monitorGroup.parentId })
        .from(monitorGroup)
        .where(eq(monitorGroup.organizationId, organizationId));
}

function collectGroupAndDescendantIds(
    rootId: string,
    groups: { id: string; parentId: string | null }[],
) {
    const childrenByParent = new Map<string, string[]>();
    for (const group of groups) {
        if (!group.parentId) continue;
        const siblings = childrenByParent.get(group.parentId) ?? [];
        siblings.push(group.id);
        childrenByParent.set(group.parentId, siblings);
    }

    const result: string[] = [];
    const stack = [rootId];
    while (stack.length > 0) {
        const current = stack.pop()!;
        result.push(current);
        const children = childrenByParent.get(current);
        if (children) {
            stack.push(...children);
        }
    }

    return result;
}

function assertNoGroupCycle(input: {
    groupId: string;
    parentId: string;
    groups: { id: string; parentId: string | null }[];
}) {
    if (input.groupId === input.parentId) {
        throw new ORPCError("BAD_REQUEST", {
            message: "A group cannot be its own parent.",
        });
    }

    const descendantIds = collectGroupAndDescendantIds(
        input.groupId,
        input.groups,
    );
    if (descendantIds.includes(input.parentId)) {
        throw new ORPCError("BAD_REQUEST", {
            message: "A group cannot be moved into one of its own subgroups.",
        });
    }
}

export const monitorsRouter = {
    list: protectedProcedure
        .input(
            z
                .object({
                    q: z.string().optional(),
                    active: z.boolean().optional(),
                    type: z.enum(MONITOR_TYPES).optional(),
                    status: z
                        .enum([
                            "up",
                            "down",
                            "degraded",
                            "maintenance",
                            "pending",
                        ])
                        .optional(),
                    groupId: z.string().optional(),
                    tagId: z.string().optional(),
                    sort: z.enum(["newest", "problems"]).default("newest"),
                    limit: z.number().int().min(1).max(1000).default(50),
                    offset: z.number().int().min(0).default(0),
                })
                .optional(),
        )
        .route({
            method: "GET",
            path: "/monitors",
            tags: ["Monitor Management"],
            summary: "List monitors",
            description:
                "Retrieve a list of monitors with optional filtering by status, type, and search query.",
        })
        .handler(async ({ input, context }) => {
            const filters = [
                eq(
                    monitor.organizationId,
                    context.session.session.activeOrganizationId!,
                ),
            ];

            if (input?.q) {
                filters.push(ilike(monitor.name, `%${input.q}%`));
            }

            if (input?.active !== undefined) {
                filters.push(eq(monitor.active, input.active));
            }

            if (input?.type) {
                filters.push(eq(monitor.type, input.type));
            }

            if (input?.groupId) {
                const groupIds = collectGroupAndDescendantIds(
                    input.groupId,
                    await getOrganizationGroups(
                        context.session.session.activeOrganizationId!,
                    ),
                );
                filters.push(inArray(monitor.groupId, groupIds));
            }

            if (input?.tagId) {
                filters.push(
                    inArray(
                        monitor.id,
                        db
                            .select({ monitorId: monitorTag.monitorId })
                            .from(monitorTag)
                            .where(eq(monitorTag.tagId, input.tagId)),
                    ),
                );
            }

            const monitorQuery = db
                .select()
                .from(monitor)
                .leftJoin(monitorGroup, eq(monitor.groupId, monitorGroup.id))
                .where(and(...filters))
                .orderBy(desc(monitor.createdAt), desc(monitor.id))
                .$dynamic();
            const needsEveryStatus =
                Boolean(input?.status) || input?.sort === "problems";
            const paginatedMonitorQuery = needsEveryStatus
                ? monitorQuery
                : monitorQuery
                      .limit(input?.limit ?? 50)
                      .offset(input?.offset ?? 0);

            const [matchingMonitors, unfilteredTotal] = await Promise.all([
                paginatedMonitorQuery,
                db.$count(monitor, and(...filters)),
            ]);

            type AggregateStatusSummary = {
                status: string;
                statusReason: string | null;
                lastCheck: Date | null;
            };
            const loadAggregateStatuses = async (
                rows: typeof matchingMonitors,
            ) => {
                const statuses = new Map<string, AggregateStatusSummary>();

                try {
                    const aggregateStatuses =
                        await getAggregateMonitorStatusesForMonitors(
                            rows.map((row) => ({
                                id: row.monitor.id,
                                workerIds:
                                    (row.monitor.workerIds as
                                        | string[]
                                        | null) ?? [],
                                locations:
                                    (row.monitor.locations as
                                        | string[]
                                        | null) ?? [],
                                interval: row.monitor.interval,
                                timeout: row.monitor.timeout,
                                retries: row.monitor.retries,
                                retryInterval: row.monitor.retryInterval,
                                incidentQuorum: row.monitor.incidentQuorum,
                            })),
                        );

                    for (const [
                        monitorId,
                        aggregateStatus,
                    ] of aggregateStatuses) {
                        statuses.set(monitorId, {
                            status: aggregateStatus.status,
                            statusReason: aggregateStatus.statusReason,
                            lastCheck: aggregateStatus.lastCheck,
                        });
                    }
                } catch (error) {
                    console.error(
                        "[monitors.list] Failed to load aggregate monitor status",
                        error,
                    );
                }

                return statuses;
            };

            // Status is derived per monitor, so filtering or sorting by it must evaluate
            // every matching monitor; the per-row enrichment below then only
            // runs for the page that is actually returned.
            let monitors = matchingMonitors;
            let total = unfilteredTotal;
            let precomputedStatuses: Map<
                string,
                AggregateStatusSummary
            > | null = null;

            if (input && needsEveryStatus) {
                precomputedStatuses =
                    await loadAggregateStatuses(matchingMonitors);
                const getStatus = (row: (typeof matchingMonitors)[number]) =>
                    precomputedStatuses?.get(row.monitor.id)?.status ??
                    "pending";
                const selected = input.status
                    ? matchingMonitors.filter(
                          (row) => getStatus(row) === input.status,
                      )
                    : [...matchingMonitors];
                if (input.sort === "problems") {
                    selected.sort((a, b) =>
                        compareByProblem(getStatus(a), getStatus(b)),
                    );
                }
                total = selected.length;
                monitors = selected.slice(
                    input.offset,
                    input.offset + input.limit,
                );
            }

            const monitorIds = monitors.map((row) => row.monitor.id);
            const createEmptyMonitorState = () => ({
                latestChangesMap: new Map<string, { timestamp: Date }>(),
                aggregateStatusesMap: new Map<
                    string,
                    {
                        status: string;
                        statusReason: string | null;
                        lastCheck: Date | null;
                    }
                >(),
            });

            const loadMonitorState = async () => {
                const [latestChanges, aggregateStatusesMap] = await Promise.all(
                    [
                        timeseries
                            .getLatestChangesForMonitors(monitorIds)
                            .catch((error) => {
                                console.error(
                                    "[monitors.list] Failed to load latest monitor changes from time-series store",
                                    error,
                                );
                                return [];
                            }),
                        precomputedStatuses ?? loadAggregateStatuses(monitors),
                    ],
                );

                const monitorState = createEmptyMonitorState();
                monitorState.aggregateStatusesMap = aggregateStatusesMap;
                for (const change of latestChanges) {
                    monitorState.latestChangesMap.set(change.monitorId, {
                        timestamp: change.timestamp,
                    });
                }

                return monitorState;
            };

            const [
                usageCounts,
                notificationCounts,
                tagsForMonitors,
                activeIncidentLinks,
                { latestChangesMap, aggregateStatusesMap },
            ] =
                monitorIds.length > 0
                    ? await Promise.all([
                          db
                              .select({
                                  monitorId: statusPageMonitor.monitorId,
                                  count: sql<number>`count(*)`.mapWith(Number),
                              })
                              .from(statusPageMonitor)
                              .where(
                                  inArray(
                                      statusPageMonitor.monitorId,
                                      monitorIds,
                                  ),
                              )
                              .groupBy(statusPageMonitor.monitorId),
                          db
                              .select({
                                  monitorId: monitorNotification.monitorId,
                                  count: sql<number>`count(*)`.mapWith(Number),
                              })
                              .from(monitorNotification)
                              .where(
                                  inArray(
                                      monitorNotification.monitorId,
                                      monitorIds,
                                  ),
                              )
                              .groupBy(monitorNotification.monitorId),
                          db
                              .select({
                                  monitorId: monitorTag.monitorId,
                                  tag: tag,
                              })
                              .from(monitorTag)
                              .innerJoin(tag, eq(monitorTag.tagId, tag.id))
                              .where(inArray(monitorTag.monitorId, monitorIds)),
                          db
                              .select({
                                  monitorId: incidentMonitor.monitorId,
                                  incidentId: incident.id,
                              })
                              .from(incidentMonitor)
                              .innerJoin(
                                  incident,
                                  eq(incidentMonitor.incidentId, incident.id),
                              )
                              .where(
                                  and(
                                      inArray(
                                          incidentMonitor.monitorId,
                                          monitorIds,
                                      ),
                                      eq(
                                          incident.organizationId,
                                          context.session.session
                                              .activeOrganizationId!,
                                      ),
                                      isNull(incident.endedAt),
                                      ne(incident.severity, "maintenance"),
                                  ),
                              )
                              // The last one wins in the map below: the newest.
                              .orderBy(asc(incident.startedAt)),
                          loadMonitorState(),
                      ])
                    : [[], [], [], [], createEmptyMonitorState()];

            const usageMap = new Map(
                usageCounts.map((c) => [c.monitorId, c.count]),
            );
            const notificationCountMap = new Map(
                notificationCounts.map((item) => [item.monitorId, item.count]),
            );
            const activeIncidentMap = new Map(
                activeIncidentLinks.map((item) => [
                    item.monitorId,
                    item.incidentId,
                ]),
            );

            const tagsByMonitor = new Map<
                string,
                (typeof tag.$inferSelect)[]
            >();
            for (const { monitorId, tag: tagRecord } of tagsForMonitors) {
                if (!tagsByMonitor.has(monitorId)) {
                    tagsByMonitor.set(monitorId, []);
                }
                tagsByMonitor.get(monitorId)?.push(tagRecord);
            }

            // Map the results to monitors
            const monitorsWithStatus = monitors.map((row) => {
                const latestChange = latestChangesMap.get(row.monitor.id);
                const aggregateStatus = aggregateStatusesMap.get(
                    row.monitor.id,
                );

                return {
                    ...row.monitor,
                    group: row.monitor_group || null,
                    tags: tagsByMonitor.get(row.monitor.id) || [],
                    status: aggregateStatus?.status || "pending",
                    statusReason: aggregateStatus?.statusReason ?? null,
                    lastCheck: aggregateStatus?.lastCheck ?? null,
                    lastStatusChange: latestChange?.timestamp ?? null,
                    usedOn: usageMap.get(row.monitor.id) || 0,
                    notificationCount:
                        notificationCountMap.get(row.monitor.id) || 0,
                    activeIncidentId:
                        activeIncidentMap.get(row.monitor.id) ?? null,
                };
            });

            return {
                items: monitorsWithStatus,
                total,
            };
        }),

    listExternalComponents: protectedProcedure
        .route({
            method: "GET",
            path: "/monitors/external-components",
            tags: ["Monitor Management"],
            summary: "List external monitor components",
            description:
                "Retrieve selectable components from an external status provider.",
        })
        .input(z.object({ type: z.literal("instatus"), url: z.string().url() }))
        .handler(async ({ input }) => {
            return listInstatusComponents(input.url);
        }),

    listGroups: protectedProcedure
        .route({
            method: "GET",
            path: "/monitors/groups",
            tags: ["Monitor Management"],
            summary: "List monitor groups",
            description: "Retrieve all monitor groups.",
        })
        .handler(async ({ context }) => {
            const groups = await db
                .select()
                .from(monitorGroup)
                .where(
                    eq(
                        monitorGroup.organizationId,
                        context.session.session.activeOrganizationId!,
                    ),
                )
                .orderBy(monitorGroup.name);
            return groups;
        }),

    createGroup: writeProcedure
        .route({
            method: "POST",
            path: "/monitors/groups",
            tags: ["Monitor Management"],
            summary: "Create monitor group",
            description: "Create a new group for organizing monitors.",
        })
        .input(
            z.object({
                name: z.string().min(1),
                parentId: z.string().nullish(),
            }),
        )
        .handler(async ({ input, context }) => {
            const organizationId =
                context.session.session.activeOrganizationId!;

            if (input.parentId) {
                await assertGroupForOrganization({
                    groupId: input.parentId,
                    organizationId,
                });
            }

            const [newGroup] = await db
                .insert(monitorGroup)
                .values({
                    id: crypto.randomUUID(),
                    name: input.name,
                    parentId: input.parentId ?? null,
                    organizationId,
                })
                .returning();
            return newGroup;
        }),

    create: writeProcedure
        .route({
            method: "POST",
            path: "/monitors",
            tags: ["Monitor Management"],
            summary: "Create monitor",
            description: "Create a new monitor with specified configuration.",
        })
        .input(
            withMonitorTimingRelations(
                z.object({
                    name: z.string().min(1),
                    type: z.enum(MONITOR_TYPES),
                    ...monitorTimingSchema,
                    groupId: z.string().nullish(),
                    tags: z.array(z.string()).optional(),
                    config: monitorConfigSchema,
                    workerIds: z.array(z.string()),
                    notificationIds: z.array(z.string()).optional(),
                    incidentPendingDuration: z.number().min(0).default(0),
                    incidentRecoveryDuration: z.number().min(0).default(0),
                    incidentQuorum: incidentQuorumSchema.default("majority"),
                    publishIncidentToStatusPage: z.boolean().default(true),
                }),
            ).refine(hasRequiredWorkers, {
                message: "At least one worker must be selected.",
                path: ["workerIds"],
            }),
        )
        .handler(async ({ input, context }) => {
            const organizationId =
                context.session.session.activeOrganizationId!;
            assertSafeMonitorUrlConfig(input.type, input.config);
            assertExternalMonitorConfig(input.type, input.config);
            await assertSafeExternalMonitorUrlConfig(input.type, input.config);

            if (input.groupId) {
                await assertGroupForOrganization({
                    groupId: input.groupId,
                    organizationId,
                });
            }

            await enforceMonitorQuotaOrThrow({
                organizationId,
                nextWorkerIds: input.workerIds,
                nextActive: true,
            });

            const selectedWorkers = await getWorkersForMonitorAssignments({
                workerIds: input.workerIds,
                options: {
                    activeOnly: true,
                    requireAll: true,
                },
            });

            const notificationIds = await resolveNotificationIdsForCreate({
                organizationId,
                notificationIds: input.notificationIds,
            });

            const newMonitor = await db.transaction(async (tx) =>
                insertMonitor(tx, {
                    organizationId,
                    name: input.name,
                    type: input.type,
                    interval: input.interval,
                    timeout: input.timeout,
                    retries: input.retries,
                    retryInterval: input.retryInterval,
                    config: input.config,
                    locations: selectedWorkers.map(
                        (selectedWorker) => selectedWorker.location,
                    ),
                    workerIds: input.workerIds,
                    groupId: input.groupId ?? null,
                    active: true,
                    incidentPendingDuration: input.incidentPendingDuration,
                    incidentRecoveryDuration: input.incidentRecoveryDuration,
                    incidentQuorum: input.incidentQuorum,
                    publishIncidentToStatusPage:
                        input.publishIncidentToStatusPage,
                    tagIds: input.tags ?? [],
                    notificationIds,
                }),
            );

            return newMonitor;
        }),

    delete: writeProcedure
        .route({
            method: "DELETE",
            path: "/monitors/{id}",
            tags: ["Monitor Management"],
            summary: "Delete monitor",
            description: "Delete a specific monitor by ID.",
        })
        .input(z.object({ id: z.string() }))
        .handler(async ({ input, context }) => {
            // Verify ownership
            const existing = await db.query.monitor.findFirst({
                where: eq(monitor.id, input.id),
            });

            if (
                !existing ||
                existing.organizationId !==
                    context.session.session.activeOrganizationId
            ) {
                throw new ORPCError("NOT_FOUND");
            }

            const now = new Date();

            const otherMonitorLink = alias(incidentMonitor, "other_link");

            await db.transaction(async (tx) => {
                // Waits for results of this monitor that are being processed.
                await lockMonitor(tx, input.id);

                // Locked first and checked for other monitors afterwards, so of
                // two monitors deleted at once the second sees the first gone.
                const openIncidents = await tx
                    .select({ id: incident.id })
                    .from(incident)
                    .where(
                        and(
                            inArray(
                                incident.id,
                                tx
                                    .select({ id: incidentMonitor.incidentId })
                                    .from(incidentMonitor)
                                    .where(
                                        eq(incidentMonitor.monitorId, input.id),
                                    ),
                            ),
                            isNull(incident.endedAt),
                            ne(incident.severity, "maintenance"),
                        ),
                    )
                    .orderBy(asc(incident.id))
                    .for("update");

                // An automatic incident only goes on if another monitor can
                // still end it; people end the manual ones.
                const ownIncidents = await tx
                    .select({ id: incident.id })
                    .from(incident)
                    .where(
                        and(
                            inArray(
                                incident.id,
                                openIncidents.map(({ id }) => id),
                            ),
                            notExists(
                                tx
                                    .select({ id: otherMonitorLink.monitorId })
                                    .from(otherMonitorLink)
                                    .innerJoin(
                                        monitor,
                                        eq(
                                            otherMonitorLink.monitorId,
                                            monitor.id,
                                        ),
                                    )
                                    .where(
                                        and(
                                            eq(
                                                otherMonitorLink.incidentId,
                                                incident.id,
                                            ),
                                            ne(monitor.id, input.id),
                                            or(
                                                ne(incident.type, "automatic"),
                                                and(
                                                    eq(monitor.active, true),
                                                    ne(
                                                        monitor.type,
                                                        "instatus",
                                                    ),
                                                ),
                                            ),
                                        ),
                                    ),
                            ),
                        ),
                    );
                const incidentIds = ownIncidents.map(({ id }) => id);

                if (incidentIds.length > 0) {
                    await tx
                        .update(incident)
                        .set({
                            status: "resolved",
                            endedAt: now,
                            resolvedAt: now,
                            updatedAt: now,
                        })
                        .where(inArray(incident.id, incidentIds));

                    await tx.insert(incidentActivity).values(
                        incidentIds.map((incidentId) => ({
                            id: crypto.randomUUID(),
                            incidentId,
                            message: `Incident automatically resolved due to monitor "${existing.name}" being deleted`,
                            type: "event",
                            createdAt: now,
                            userId: getAuditUserId(context),
                        })),
                    );
                }

                await tx.delete(monitor).where(eq(monitor.id, input.id));
            });
            invalidateMonitorEventMetadataCache(input.id);
            return { success: true };
        }),

    toggle: writeProcedure
        .route({
            method: "POST",
            path: "/monitors/{id}/toggle",
            tags: ["Monitor Management"],
            summary: "Toggle monitor status",
            description: "Enable or disable a specific monitor.",
        })
        .input(z.object({ id: z.string(), active: z.boolean() }))
        .handler(async ({ input, context }) => {
            const existing = await db.query.monitor.findFirst({
                where: eq(monitor.id, input.id),
            });

            if (
                !existing ||
                existing.organizationId !==
                    context.session.session.activeOrganizationId
            ) {
                throw new ORPCError("NOT_FOUND");
            }

            if (input.active) {
                const existingWorkerIds =
                    (existing.workerIds as string[] | null) ?? [];

                if (
                    existing.type !== "instatus" &&
                    existingWorkerIds.length === 0
                ) {
                    throw new ORPCError("BAD_REQUEST", {
                        message:
                            "Monitor has no assigned workers. Select at least one worker before re-enabling it.",
                    });
                }

                await enforceMonitorQuotaOrThrow({
                    organizationId: existing.organizationId,
                    nextWorkerIds: existingWorkerIds,
                    nextActive: true,
                    excludeMonitorId: existing.id,
                });
            }

            await db
                .update(monitor)
                .set({
                    active: input.active,
                    pauseReason: null,
                })
                .where(eq(monitor.id, input.id));

            invalidateMonitorEventMetadataCache(input.id);
            return { success: true };
        }),

    update: writeProcedure
        .route({
            method: "PATCH",
            path: "/monitors/{id}",
            tags: ["Monitor Management"],
            summary: "Update monitor",
            description: "Update the configuration of an existing monitor.",
        })
        .input(
            withMonitorTimingRelations(
                z.object({
                    id: z.string(),
                    name: z.string().min(1),
                    type: z.enum(MONITOR_TYPES),
                    ...monitorTimingSchema,
                    groupId: z.string().nullish(),
                    tags: z.array(z.string()).optional(),
                    config: monitorConfigSchema,
                    workerIds: z.array(z.string()),
                    notificationIds: z.array(z.string()).optional(),
                    incidentPendingDuration: z.number().min(0).default(0),
                    incidentRecoveryDuration: z.number().min(0).default(0),
                    // No default: clients that don't know it must not reset it.
                    incidentQuorum: incidentQuorumSchema.optional(),
                    publishIncidentToStatusPage: z.boolean().default(false),
                    active: z.boolean().default(true),
                }),
            ).refine(hasRequiredWorkers, {
                message: "At least one worker must be selected.",
                path: ["workerIds"],
            }),
        )
        .handler(async ({ input, context }) => {
            assertSafeMonitorUrlConfig(input.type, input.config);
            assertExternalMonitorConfig(input.type, input.config);
            await assertSafeExternalMonitorUrlConfig(input.type, input.config);

            const existing = await db.query.monitor.findFirst({
                where: eq(monitor.id, input.id),
            });

            if (
                !existing ||
                existing.organizationId !==
                    context.session.session.activeOrganizationId
            ) {
                throw new ORPCError("NOT_FOUND");
            }

            if (input.groupId) {
                await assertGroupForOrganization({
                    groupId: input.groupId,
                    organizationId: existing.organizationId,
                });
            }

            await enforceMonitorQuotaOrThrow({
                organizationId: existing.organizationId,
                nextWorkerIds: input.workerIds,
                nextActive: input.active,
                excludeMonitorId: existing.id,
            });

            const selectedWorkers = await getWorkersForMonitorAssignments({
                workerIds: input.workerIds,
                options: {
                    activeOnly: true,
                    requireAll: true,
                },
            });

            const notificationIds =
                input.notificationIds === undefined
                    ? undefined
                    : await assertNotificationIdsForOrganization({
                          organizationId: existing.organizationId,
                          notificationIds: input.notificationIds,
                      });

            await db.transaction(async (tx) => {
                await tx
                    .update(monitor)
                    .set({
                        name: input.name,
                        type: input.type,
                        interval: input.interval,
                        timeout: input.timeout,
                        retries: input.retries,
                        retryInterval: input.retryInterval,
                        groupId: input.groupId,
                        config: input.config,
                        locations: selectedWorkers.map(
                            (selectedWorker) => selectedWorker.location,
                        ),
                        workerIds: input.workerIds,
                        incidentPendingDuration: input.incidentPendingDuration,
                        incidentRecoveryDuration:
                            input.incidentRecoveryDuration,
                        incidentQuorum: input.incidentQuorum,
                        publishIncidentToStatusPage:
                            input.publishIncidentToStatusPage,
                        active: input.active,
                        pauseReason: null,
                    })
                    .where(eq(monitor.id, input.id));

                if (input.tags) {
                    // Remove existing tags
                    await tx
                        .delete(monitorTag)
                        .where(eq(monitorTag.monitorId, input.id));

                    // Add new tags
                    if (input.tags.length > 0) {
                        await tx.insert(monitorTag).values(
                            input.tags.map((tagId) => ({
                                monitorId: input.id,
                                tagId,
                            })),
                        );
                    }
                }

                if (notificationIds !== undefined) {
                    await tx
                        .delete(monitorNotification)
                        .where(eq(monitorNotification.monitorId, input.id));

                    if (notificationIds.length > 0) {
                        await tx.insert(monitorNotification).values(
                            notificationIds.map((notificationId) => ({
                                monitorId: input.id,
                                integrationConfigId: notificationId,
                            })),
                        );
                    }
                }
            });

            invalidateMonitorEventMetadataCache(input.id);
            return { success: true };
        }),

    bulkAssignWorkers: writeProcedure
        .route({
            method: "POST",
            path: "/monitors/bulk-assign-workers",
            tags: ["Monitor Management"],
            summary: "Bulk assign workers to monitors",
            description:
                "Add or replace one or more workers across multiple monitors in one operation.",
        })
        .input(
            z.object({
                monitorIds: z.array(z.string()).min(1),
                workerIds: z.array(z.string()).min(1),
                mode: z.enum(["add", "replace"]),
            }),
        )
        .handler(async ({ input, context }) => {
            const organizationId =
                context.session.session.activeOrganizationId!;
            const monitorIds = [...new Set(input.monitorIds)];
            const selectedWorkerIds = [...new Set(input.workerIds)];

            await getWorkersForMonitorAssignments({
                workerIds: selectedWorkerIds,
                options: { activeOnly: true, requireAll: true },
            });

            const monitors = await db
                .select({
                    id: monitor.id,
                    workerIds: monitor.workerIds,
                })
                .from(monitor)
                .where(
                    and(
                        eq(monitor.organizationId, organizationId),
                        inArray(monitor.id, monitorIds),
                    ),
                );

            if (monitors.length !== monitorIds.length) {
                throw new ORPCError("NOT_FOUND", {
                    message:
                        "One or more selected monitors could not be found.",
                });
            }

            const nextWorkerIdsByMonitor = new Map<string, string[]>();
            for (const monitorRecord of monitors) {
                const existingWorkerIds =
                    (monitorRecord.workerIds as string[] | null) ?? [];
                const nextWorkerIds =
                    input.mode === "replace"
                        ? selectedWorkerIds
                        : [
                              ...new Set([
                                  ...existingWorkerIds,
                                  ...selectedWorkerIds,
                              ]),
                          ];
                nextWorkerIdsByMonitor.set(monitorRecord.id, nextWorkerIds);
            }

            const quotaState = await getOrganizationQuotaState(organizationId);
            if (quotaState.regionsPerMonitorLimit !== null) {
                const regionLimit = quotaState.regionsPerMonitorLimit;
                const overflowCount = monitors.filter(
                    (monitorRecord) =>
                        (nextWorkerIdsByMonitor.get(monitorRecord.id)?.length ??
                            0) > regionLimit,
                ).length;

                if (overflowCount > 0) {
                    throw new ORPCError("FORBIDDEN", {
                        message: `This change would exceed the limit of ${regionLimit} worker(s) per monitor on ${overflowCount} monitor(s). No monitors were updated.`,
                    });
                }
            }

            const allWorkerIds = [
                ...new Set([...nextWorkerIdsByMonitor.values()].flat()),
            ];
            const workerRows = await db
                .select({ id: worker.id, location: worker.location })
                .from(worker)
                .where(inArray(worker.id, allWorkerIds));
            const locationByWorkerId = new Map(
                workerRows.map((workerRow) => [
                    workerRow.id,
                    workerRow.location,
                ]),
            );

            await db.transaction(async (tx) => {
                for (const monitorRecord of monitors) {
                    const nextWorkerIds =
                        nextWorkerIdsByMonitor.get(monitorRecord.id) ?? [];
                    const nextLocations = [
                        ...new Set(
                            nextWorkerIds
                                .map((workerId) =>
                                    locationByWorkerId.get(workerId),
                                )
                                .filter(
                                    (location): location is string =>
                                        location !== undefined,
                                ),
                        ),
                    ];

                    await tx
                        .update(monitor)
                        .set({
                            workerIds: nextWorkerIds,
                            locations: nextLocations,
                        })
                        .where(eq(monitor.id, monitorRecord.id));
                }
            });

            for (const monitorId of monitorIds) {
                invalidateMonitorEventMetadataCache(monitorId);
            }
            return { updatedCount: monitors.length };
        }),

    get: protectedProcedure
        .route({
            method: "GET",
            path: "/monitors/{id}",
            tags: ["Monitor Management"],
            summary: "Get monitor",
            description: "Retrieve details of a specific monitor.",
        })
        .input(z.object({ id: z.string() }))
        .handler(async ({ input, context }) => {
            const row = await db
                .select()
                .from(monitor)
                .leftJoin(monitorGroup, eq(monitor.groupId, monitorGroup.id))
                .where(
                    and(
                        eq(monitor.id, input.id),
                        eq(
                            monitor.organizationId,
                            context.session.session.activeOrganizationId!,
                        ),
                    ),
                )
                .limit(1);

            const found = row[0];

            if (!found) {
                throw new ORPCError("NOT_FOUND");
            }

            const [latestEvent, latestChange, activeIncidentLink] =
                await Promise.all([
                    withTimeSeriesFallback("get.latestEvent", undefined, () =>
                        timeseries.getLatestEventForMonitor(found.monitor.id),
                    ),
                    withTimeSeriesFallback("get.latestChange", undefined, () =>
                        timeseries.getLatestChangeForMonitor(found.monitor.id),
                    ),
                    db
                        .select({ incidentId: incident.id })
                        .from(incidentMonitor)
                        .innerJoin(
                            incident,
                            eq(incidentMonitor.incidentId, incident.id),
                        )
                        .where(
                            and(
                                eq(incidentMonitor.monitorId, found.monitor.id),
                                eq(
                                    incident.organizationId,
                                    context.session.session
                                        .activeOrganizationId!,
                                ),
                                isNull(incident.endedAt),
                                ne(incident.severity, "maintenance"),
                            ),
                        )
                        .orderBy(desc(incident.startedAt))
                        .limit(1),
                ]);

            // Fetch tags for this monitor
            const monitorTags = await db
                .select({
                    tag: tag,
                })
                .from(monitorTag)
                .innerJoin(tag, eq(monitorTag.tagId, tag.id))
                .where(eq(monitorTag.monitorId, found.monitor.id));

            const notifications = await db
                .select({
                    id: integrationConfig.id,
                    name: integrationConfig.name,
                    type: integrationConfig.type,
                    active: integrationConfig.active,
                    isDefault: integrationConfig.isDefault,
                })
                .from(monitorNotification)
                .innerJoin(
                    integrationConfig,
                    eq(
                        monitorNotification.integrationConfigId,
                        integrationConfig.id,
                    ),
                )
                .where(eq(monitorNotification.monitorId, found.monitor.id));

            const monitorWorkerIds =
                (found.monitor.workerIds as string[] | null) ?? [];
            const monitorLocations =
                (found.monitor.locations as string[] | null) ?? [];
            const [monitorWorkers, aggregateStatus] = await Promise.all([
                getWorkersForMonitorAssignments({
                    workerIds: monitorWorkerIds,
                    locations: monitorLocations,
                }),
                withTimeSeriesFallback("get.aggregateStatus", null, () =>
                    getAggregateMonitorStatusForMonitor({
                        id: found.monitor.id,
                        workerIds: monitorWorkerIds,
                        locations: monitorLocations,
                        interval: found.monitor.interval,
                        timeout: found.monitor.timeout,
                        retries: found.monitor.retries,
                        retryInterval: found.monitor.retryInterval,
                        incidentQuorum: found.monitor.incidentQuorum,
                    }),
                ),
            ]);

            return {
                ...found.monitor,
                group: found.monitor_group || null,
                tags: monitorTags.map((mt) => mt.tag),
                notificationIds: notifications.map(
                    (notification) => notification.id,
                ),
                notifications,
                workers: monitorWorkers,
                status:
                    aggregateStatus?.status || latestEvent?.status || "pending",
                statusReason: aggregateStatus?.statusReason ?? null,
                lastCheck: latestEvent?.timestamp ?? null,
                lastStatusChange: latestChange?.timestamp ?? null,
                activeIncidentId: activeIncidentLink[0]?.incidentId ?? null,
            };
        }),

    getStats: protectedProcedure
        .route({
            method: "GET",
            path: "/monitors/{monitorId}/stats",
            tags: ["Monitor Management"],
            summary: "Get monitor stats",
            description: "Get uptime and latency statistics for a monitor.",
        })
        .input(
            z.object({
                monitorId: z.string(),
                range: responseTimeRangeSchema,
            }),
        )
        .handler(async ({ input, context }) => {
            const existing = await db.query.monitor.findFirst({
                where: (t, { eq, and }) =>
                    and(
                        eq(t.id, input.monitorId),
                        eq(
                            t.organizationId,
                            context.session.session.activeOrganizationId!,
                        ),
                    ),
            });

            if (!existing) {
                throw new ORPCError("NOT_FOUND");
            }

            const startDate = getResponseTimeRangeStart(
                input.range,
                existing.createdAt,
            );

            const avgPing = await withTimeSeriesFallback(
                "getStats.averageLatency",
                null,
                () => timeseries.getAverageLatency(input.monitorId, startDate),
            );

            return {
                avgPing: avgPing === null ? 0 : Math.round(avgPing),
            };
        }),

    getTimeline: protectedProcedure
        .route({
            method: "GET",
            path: "/monitors/{monitorId}/timeline",
            tags: ["Monitor Management"],
            summary: "Get monitor status timeline",
            description: "Get paginated status changes for a monitor",
        })
        .input(
            z.object({
                monitorId: z.string(),
                limit: z.number().min(1).max(100).default(20),
                cursor: z.number().optional(), // Timestamp cursor
            }),
        )
        .output(
            z.object({
                items: z.array(
                    z.object({
                        id: z.string(),
                        status: z.string(),
                        timestamp: z.string(),
                        location: z.string().optional(),
                    }),
                ),
                nextCursor: z.number().optional(),
            }),
        )
        .handler(async ({ input, context }) => {
            const { session } = context.session;

            // Ensure user has access to this monitor
            const mon = await db.query.monitor.findFirst({
                where: (t, { eq, and }) =>
                    and(
                        eq(t.id, input.monitorId),
                        eq(t.organizationId, session.activeOrganizationId!),
                    ),
            });

            if (!mon) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Monitor not found",
                });
            }

            const { limit, cursor } = input;

            const changes = await withTimeSeriesFallback(
                "getTimeline",
                [],
                () =>
                    timeseries.getChangeTimeline({
                        monitorId: input.monitorId,
                        limit: limit + 1,
                        cursorBefore: cursor ? new Date(cursor) : undefined,
                    }),
            );

            const nextCursor =
                changes.length > limit
                    ? changes[limit]?.timestamp.getTime()
                    : undefined;

            return {
                items: changes.slice(0, limit).map((change) => ({
                    id: change.id,
                    status: change.status,
                    timestamp: change.timestamp.toISOString(),
                    location: change.location || undefined,
                })),
                nextCursor,
            };
        }),

    getResponseTimes: protectedProcedure
        .route({
            method: "GET",
            path: "/monitors/{monitorId}/response-times",
            tags: ["monitors"],
            summary: "Get response times",
            description: "Retrieve historical response time data for charts.",
        })
        .input(
            z.object({
                monitorId: z.string(),
                range: responseTimeRangeSchema,
                workerIds: z.array(z.string()).optional().default([]),
                allChecks: z.boolean().optional().default(false),
                bucketSeconds: z.number().int().min(60).max(86_400).optional(),
                bucketQuantile: responseTimeQuantileSchema
                    .optional()
                    .default("p99"),
                bucketAggregation: z
                    .enum(["quantile", "average"])
                    .optional()
                    .default("quantile"),
                groupByLocation: z.boolean().optional().default(false),
            }),
        )
        .handler(async ({ input, context }) => {
            const { session } = context.session;
            // Ensure access
            const mon = await db.query.monitor.findFirst({
                where: (t, { eq, and }) =>
                    and(
                        eq(t.id, input.monitorId),
                        eq(t.organizationId, session.activeOrganizationId!),
                    ),
            });

            if (!mon) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Monitor not found",
                });
            }

            const startDate = getResponseTimeRangeStart(
                input.range,
                mon.createdAt,
            );

            const filterLocations =
                input.workerIds.length > 0 && !input.workerIds.includes("all")
                    ? input.workerIds
                    : undefined;

            // Scale the cap by worker count; a single shared cap would shrink the
            // visible time window as more workers compete for the same row budget.
            const workerCount = Math.max(filterLocations?.length ?? 1, 1);
            const shouldBucket =
                !input.allChecks && input.bucketSeconds !== undefined;
            const limit =
                input.allChecks || shouldBucket ? null : 2000 * workerCount;

            const events = await withTimeSeriesFallback(
                "getResponseTimes",
                [],
                () =>
                    timeseries.getResponseTimes({
                        monitorId: input.monitorId,
                        since: startDate,
                        locations: filterLocations,
                        limit,
                        bucketSeconds: shouldBucket
                            ? input.bucketSeconds
                            : undefined,
                        bucketQuantile: shouldBucket
                            ? getResponseTimeQuantileRatio(input.bucketQuantile)
                            : undefined,
                        bucketAggregation: shouldBucket
                            ? input.bucketAggregation
                            : undefined,
                        groupByLocation: shouldBucket
                            ? input.groupByLocation
                            : undefined,
                    }),
            );

            return events.map((e) => ({
                timestamp: e.timestamp.toISOString(),
                location: e.location ?? "",
                status: e.status ?? undefined,
                latency: e.latency,
                dnsLookup: e.dnsLookup ?? undefined,
                tcpConnect: e.tcpConnect ?? undefined,
                tlsHandshake: e.tlsHandshake ?? undefined,
                ttfb: e.ttfb ?? undefined,
                transfer: e.transfer ?? undefined,
            }));
        }),

    getStatusCodeDistribution: protectedProcedure
        .route({
            method: "GET",
            path: "/monitors/{monitorId}/status-codes",
            tags: ["monitors"],
            summary: "Get status code distribution",
            description:
                "Retrieve historical HTTP status code counts for a monitor.",
        })
        .input(
            z.object({
                monitorId: z.string(),
                range: responseTimeRangeSchema,
            }),
        )
        .handler(async ({ input, context }) => {
            const { session } = context.session;
            const mon = await db.query.monitor.findFirst({
                where: (t, { eq, and }) =>
                    and(
                        eq(t.id, input.monitorId),
                        eq(t.organizationId, session.activeOrganizationId!),
                    ),
            });

            if (!mon) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Monitor not found",
                });
            }

            if (!URL_MONITOR_TYPES.has(mon.type)) {
                return [];
            }

            const startDate = getResponseTimeRangeStart(
                input.range,
                mon.createdAt,
            );
            const statusCodes = await withTimeSeriesFallback(
                "getStatusCodeDistribution",
                [],
                () =>
                    timeseries.getStatusCodeDistribution({
                        monitorId: input.monitorId,
                        since: startDate,
                    }),
            );

            return statusCodes.map((row) => ({
                statusCode: row.statusCode,
                count: row.count,
            }));
        }),

    getAvailability: protectedProcedure
        .route({
            method: "GET",
            path: "/monitors/{monitorId}/availability",
            tags: ["monitors"],
            summary: "Get availability",
            description:
                "Calculate availability percentage and incident statistics for a monitor over time.",
        })
        .input(z.object({ monitorId: z.string() }))
        .handler(async ({ input, context }) => {
            const { session } = context.session;
            const mon = await db.query.monitor.findFirst({
                where: (t, { eq, and }) =>
                    and(
                        eq(t.id, input.monitorId),
                        eq(t.organizationId, session.activeOrganizationId!),
                    ),
            });
            if (!mon) throw new ORPCError("NOT_FOUND");

            const nowMs = Date.now();
            const monitorCreatedAt = mon.createdAt.getTime();
            const incidents = await db
                .select({
                    startedAt: incident.startedAt,
                    endedAt: incident.endedAt,
                    plannedEndAt: incident.plannedEndAt,
                    severity: incident.severity,
                })
                .from(incidentMonitor)
                .innerJoin(
                    incident,
                    eq(incidentMonitor.incidentId, incident.id),
                )
                .where(
                    and(
                        eq(incidentMonitor.monitorId, input.monitorId),
                        eq(
                            incident.organizationId,
                            session.activeOrganizationId!,
                        ),
                        lte(incident.startedAt, new Date(nowMs)),
                        or(
                            isNull(incident.endedAt),
                            gte(incident.endedAt, mon.createdAt),
                        ),
                    ),
                )
                .orderBy(incident.startedAt);

            const calculateStats = (startDate: Date | null) =>
                calculateAvailabilityStats({
                    incidents,
                    periodStartMs: startDate
                        ? Math.max(startDate.getTime(), monitorCreatedAt)
                        : monitorCreatedAt,
                    nowMs,
                });

            const now = new Date();
            const day = new Date();
            day.setHours(now.getHours() - 24);
            const week = new Date();
            week.setDate(now.getDate() - 7);
            const month = new Date();
            month.setDate(now.getDate() - 30);
            const year = new Date();
            year.setDate(now.getDate() - 365);

            return {
                today: calculateStats(day),
                week: calculateStats(week),
                month: calculateStats(month),
                year: calculateStats(year),
                all: calculateStats(null),
            };
        }),

    getBatchLatencySparkline: protectedProcedure
        .input(
            z.object({
                monitorIds: z.array(z.string()).max(1000),
            }),
        )
        .handler(async ({ input, context }) => {
            const { session } = context.session;
            const monitorIds = [...new Set(input.monitorIds)];

            if (monitorIds.length === 0) {
                return {};
            }

            // Verify access to all requested monitors
            const monitors = await db
                .select({ id: monitor.id })
                .from(monitor)
                .where(
                    and(
                        inArray(monitor.id, monitorIds),
                        eq(
                            monitor.organizationId,
                            session.activeOrganizationId!,
                        ),
                    ),
                );

            const accessibleIds = new Set(monitors.map((m) => m.id));
            const filteredIds = monitorIds.filter((id) =>
                accessibleIds.has(id),
            );

            if (filteredIds.length === 0) {
                return {};
            }

            const rows = await timeseries.getRecentLatenciesByMonitor(
                filteredIds,
                20,
            );

            // Group by monitorId
            const sparklineData: Record<string, number[]> = {};
            for (const row of rows) {
                let arr = sparklineData[row.monitorId];
                if (!arr) {
                    arr = [];
                    sparklineData[row.monitorId] = arr;
                }
                arr.push(row.latency);
            }

            return sparklineData;
        }),

    updateGroup: writeProcedure
        .route({
            method: "PATCH",
            path: "/monitors/groups/{id}",
            tags: ["Monitor Management"],
            summary: "Update monitor group",
            description: "Update the name of an existing monitor group.",
        })
        .input(
            z.object({
                id: z.string(),
                name: z.string().min(1).optional(),
                parentId: z.string().nullish(),
            }),
        )
        .handler(async ({ input, context }) => {
            const organizationId = context.session.session.activeOrganizationId;
            const existing = await db.query.monitorGroup.findFirst({
                where: eq(monitorGroup.id, input.id),
            });

            if (!existing || existing.organizationId !== organizationId) {
                throw new ORPCError("NOT_FOUND");
            }

            const updates: { name?: string; parentId?: string | null } = {};

            if (input.name !== undefined) {
                updates.name = input.name;
            }

            if (input.parentId !== undefined) {
                if (input.parentId) {
                    await assertGroupForOrganization({
                        groupId: input.parentId,
                        organizationId: existing.organizationId,
                    });
                    assertNoGroupCycle({
                        groupId: input.id,
                        parentId: input.parentId,
                        groups: await getOrganizationGroups(
                            existing.organizationId,
                        ),
                    });
                }
                updates.parentId = input.parentId ?? null;
            }

            if (Object.keys(updates).length === 0) {
                return existing;
            }

            const [updated] = await db
                .update(monitorGroup)
                .set(updates)
                .where(eq(monitorGroup.id, input.id))
                .returning();

            return updated;
        }),

    deleteGroup: writeProcedure
        .route({
            method: "DELETE",
            path: "/monitors/groups/{id}",
            tags: ["Monitor Management"],
            summary: "Delete monitor group",
            description:
                "Delete a monitor group. Child groups are promoted to the deleted group's parent, and monitors in this group have their groupId set to null.",
        })
        .input(z.object({ id: z.string() }))
        .handler(async ({ input, context }) => {
            const existing = await db.query.monitorGroup.findFirst({
                where: eq(monitorGroup.id, input.id),
            });

            if (
                !existing ||
                existing.organizationId !==
                    context.session.session.activeOrganizationId
            ) {
                throw new ORPCError("NOT_FOUND");
            }

            await db.transaction(async (tx) => {
                await tx
                    .update(monitorGroup)
                    .set({ parentId: existing.parentId })
                    .where(eq(monitorGroup.parentId, input.id));

                await tx
                    .delete(monitorGroup)
                    .where(eq(monitorGroup.id, input.id));
            });

            return { success: true };
        }),

    listTags: protectedProcedure
        .route({
            method: "GET",
            path: "/monitors/tags",
            tags: ["Monitor Management"],
            summary: "List monitor tags",
            description: "Retrieve all monitor tags.",
        })
        .handler(async ({ context }) => {
            const tags = await db
                .select()
                .from(tag)
                .where(
                    eq(
                        tag.organizationId,
                        context.session.session.activeOrganizationId!,
                    ),
                )
                .orderBy(desc(tag.createdAt));
            return tags;
        }),

    createTag: writeProcedure
        .route({
            method: "POST",
            path: "/monitors/tags",
            tags: ["Monitor Management"],
            summary: "Create monitor tag",
            description: "Create a new tag for organizing monitors.",
        })
        .input(
            z.object({
                name: z.string().min(1),
                color: z.string().default("#3b82f6"),
            }),
        )
        .handler(async ({ input, context }) => {
            const [newTag] = await db
                .insert(tag)
                .values({
                    id: crypto.randomUUID(),
                    name: input.name,
                    color: input.color,
                    organizationId:
                        context.session.session.activeOrganizationId!,
                })
                .returning();
            return newTag;
        }),

    updateTag: writeProcedure
        .route({
            method: "PATCH",
            path: "/monitors/tags/{id}",
            tags: ["Monitor Management"],
            summary: "Update monitor tag",
            description: "Update a tag's name or color.",
        })
        .input(
            z.object({
                id: z.string(),
                name: z.string().min(1).optional(),
                color: z.string().optional(),
            }),
        )
        .handler(async ({ input, context }) => {
            const existing = await db.query.tag.findFirst({
                where: eq(tag.id, input.id),
            });

            if (
                !existing ||
                existing.organizationId !==
                    context.session.session.activeOrganizationId
            ) {
                throw new ORPCError("NOT_FOUND");
            }

            const updates: { name?: string; color?: string } = {};
            if (input.name) updates.name = input.name;
            if (input.color) updates.color = input.color;

            const [updated] = await db
                .update(tag)
                .set(updates)
                .where(eq(tag.id, input.id))
                .returning();

            return updated;
        }),

    deleteTag: writeProcedure
        .route({
            method: "DELETE",
            path: "/monitors/tags/{id}",
            tags: ["Monitor Management"],
            summary: "Delete monitor tag",
            description:
                "Delete a tag. This will also remove the tag from all monitors.",
        })
        .input(z.object({ id: z.string() }))
        .handler(async ({ input, context }) => {
            const existing = await db.query.tag.findFirst({
                where: eq(tag.id, input.id),
            });

            if (
                !existing ||
                existing.organizationId !==
                    context.session.session.activeOrganizationId
            ) {
                throw new ORPCError("NOT_FOUND");
            }

            await db.delete(tag).where(eq(tag.id, input.id));
            return { success: true };
        }),

    addTagToMonitor: writeProcedure
        .route({
            method: "POST",
            path: "/monitors/{monitorId}/tags/{tagId}",
            tags: ["Monitor Management"],
            summary: "Add tag to monitor",
            description: "Associate a tag with a monitor.",
        })
        .input(z.object({ monitorId: z.string(), tagId: z.string() }))
        .handler(async ({ input, context }) => {
            const mon = await db.query.monitor.findFirst({
                where: eq(monitor.id, input.monitorId),
            });

            if (
                !mon ||
                mon.organizationId !==
                    context.session.session.activeOrganizationId
            ) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Monitor not found",
                });
            }

            const tagRecord = await db.query.tag.findFirst({
                where: eq(tag.id, input.tagId),
            });

            if (
                !tagRecord ||
                tagRecord.organizationId !==
                    context.session.session.activeOrganizationId
            ) {
                throw new ORPCError("NOT_FOUND", { message: "Tag not found" });
            }

            await db
                .insert(monitorTag)
                .values({
                    monitorId: input.monitorId,
                    tagId: input.tagId,
                })
                .onConflictDoNothing();

            return { success: true };
        }),

    removeTagFromMonitor: writeProcedure
        .route({
            method: "DELETE",
            path: "/monitors/{monitorId}/tags/{tagId}",
            tags: ["Monitor Management"],
            summary: "Remove tag from monitor",
            description: "Remove a tag association from a monitor.",
        })
        .input(z.object({ monitorId: z.string(), tagId: z.string() }))
        .handler(async ({ input, context }) => {
            const mon = await db.query.monitor.findFirst({
                where: eq(monitor.id, input.monitorId),
            });

            if (
                !mon ||
                mon.organizationId !==
                    context.session.session.activeOrganizationId
            ) {
                throw new ORPCError("NOT_FOUND");
            }

            await db
                .delete(monitorTag)
                .where(
                    and(
                        eq(monitorTag.monitorId, input.monitorId),
                        eq(monitorTag.tagId, input.tagId),
                    ),
                );

            return { success: true };
        }),
    nuke: writeProcedure
        .input(
            z.object({
                monitorId: z.string(),
            }),
        )
        .handler(async ({ input, context }) => {
            const { session } = context.session;

            if (!input.monitorId) {
                return {};
            }

            const monitors = await db
                .select({ id: monitor.id })
                .from(monitor)
                .where(
                    and(
                        eq(monitor.id, input.monitorId),
                        eq(
                            monitor.organizationId,
                            session.activeOrganizationId!,
                        ),
                    ),
                );

            if (monitors.length === 0) {
                throw new ORPCError("NOT_FOUND");
            }

            const relatedIncidents = await db
                .select({ id: incident.id })
                .from(incident)
                .innerJoin(
                    incidentMonitor,
                    eq(incident.id, incidentMonitor.incidentId),
                )
                .where(
                    and(
                        eq(incidentMonitor.monitorId, input.monitorId),
                        eq(
                            incident.organizationId,
                            session.activeOrganizationId!,
                        ),
                    ),
                );

            await timeseries.deleteAllForMonitor(input.monitorId);

            if (relatedIncidents.length > 0) {
                await db.delete(incident).where(
                    and(
                        eq(
                            incident.organizationId,
                            session.activeOrganizationId!,
                        ),
                        inArray(
                            incident.id,
                            relatedIncidents.map(
                                (relatedIncident) => relatedIncident.id,
                            ),
                        ),
                    ),
                );
            }

            return {
                success: true,
            };
        }),
};
