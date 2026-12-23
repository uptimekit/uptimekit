import { ORPCError } from "@orpc/server";
import { db } from "@uptimekit/db";
import {
    incident,
    incidentActivity,
    incidentMonitor,
    incidentStatusPage,
} from "@uptimekit/db/schema/incidents";
import { monitor } from "@uptimekit/db/schema/monitors";
import { statusPage } from "@uptimekit/db/schema/status-pages";
import { and, desc, eq, ilike, inArray, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure, writeProcedure } from "../index";
import { getAuditUserId } from "../lib/audit-user";
import { publishAppEvent } from "../lib/events";
import { getClosingTime } from "../lib/maintenance-status";

const incidentTimestampSchema = z.coerce.date();
const incidentPaginationNumberSchema = z.preprocess(
    (value) =>
        typeof value === "string" && value.trim() === "" ? Number.NaN : value,
    z.coerce.number(),
);

const incidentStatusSchema = z.enum([
    "investigating",
    "identified",
    "monitoring",
    "resolved",
]);
const incidentSeveritySchema = z.enum([
    "minor",
    "major",
    "critical",
    "maintenance",
]);

type IncidentStatus = z.infer<typeof incidentStatusSchema>;
type IncidentSeverity = z.infer<typeof incidentSeveritySchema>;

const incidentSeverityRank: Record<IncidentSeverity, number> = {
    minor: 0,
    maintenance: 0,
    major: 1,
    critical: 2,
};

const openIncidentStatusRank: Record<
    Exclude<IncidentStatus, "resolved">,
    number
> = {
    investigating: 0,
    identified: 1,
    monitoring: 2,
};

const incidentUpdateInputSchema = z.object({
    id: z.string(),
    title: z.string().min(1),
    description: z.string().optional(),
    severity: incidentSeveritySchema,
    startedAt: incidentTimestampSchema,
    plannedEndAt: incidentTimestampSchema.nullable().optional(),
    endedAt: incidentTimestampSchema.nullable().optional(),
    monitorIds: z.array(z.string()).default([]),
    statusPageIds: z.array(z.string()).default([]),
});

const mergeIncidentsInputSchema = z
    .object({
        targetIncidentId: z.string(),
        sourceIncidentIds: z.array(z.string()).min(1).max(25),
    })
    .superRefine((value, ctx) => {
        const uniqueSourceIds = new Set(value.sourceIncidentIds);

        if (uniqueSourceIds.size !== value.sourceIncidentIds.length) {
            ctx.addIssue({
                code: "custom",
                message: "Source incidents must be unique",
                path: ["sourceIncidentIds"],
            });
        }

        if (uniqueSourceIds.has(value.targetIncidentId)) {
            ctx.addIssue({
                code: "custom",
                message: "Target incident cannot also be a source incident",
                path: ["targetIncidentId"],
            });
        }
    });

function getActiveOrganizationId(
    activeOrganizationId: string | null | undefined,
) {
    if (!activeOrganizationId) {
        throw new ORPCError("UNAUTHORIZED", {
            message: "No active organization",
        });
    }

    return activeOrganizationId;
}

function ensureValidTimeline(
    startedAt: Date,
    endedAt: Date | null,
    plannedEndAt: Date | null = null,
) {
    if (endedAt && endedAt.getTime() < startedAt.getTime()) {
        throw new ORPCError("BAD_REQUEST", {
            message: "Incident end time cannot be before the start time",
        });
    }

    if (plannedEndAt && plannedEndAt.getTime() < startedAt.getTime()) {
        throw new ORPCError("BAD_REQUEST", {
            message: "Planned end time cannot be before the start time",
        });
    }
}

function formatTimelineChange(
    label: string,
    previous: Date | null,
    next: Date | null,
) {
    const previousText = previous ? previous.toISOString() : "unset";
    const nextText = next ? next.toISOString() : "unset";
    return `${label} changed from ${previousText} to ${nextText}`;
}

function deriveStatusForEndedAt(
    existingStatus: string,
    acknowledgedAt: Date | null,
    endedAt: Date | null,
) {
    if (endedAt) {
        return "resolved";
    }

    if (existingStatus === "resolved") {
        return acknowledgedAt ? "identified" : "investigating";
    }

    return existingStatus as z.infer<typeof incidentStatusSchema>;
}

function parseIncidentStatus(status: string): IncidentStatus {
    return incidentStatusSchema.catch("investigating").parse(status);
}

function parseIncidentSeverity(severity: string): IncidentSeverity {
    return incidentSeveritySchema.catch("major").parse(severity);
}

function getHighestSeverity(items: { severity: string }[]) {
    if (items.every((item) => item.severity === "maintenance")) {
        return "maintenance";
    }

    return items.reduce<IncidentSeverity>((highest, item) => {
        const severity = parseIncidentSeverity(item.severity);

        return incidentSeverityRank[severity] > incidentSeverityRank[highest]
            ? severity
            : highest;
    }, "minor");
}

function getMergedIncidentStatus(
    target: { endedAt: Date | null; status: string },
    items: { endedAt: Date | null; status: string }[],
    endedAt: Date | null,
) {
    if (endedAt) {
        return "resolved";
    }

    const targetStatus = parseIncidentStatus(target.status);
    if (!target.endedAt && targetStatus !== "resolved") {
        const allOpenStatuses = items
            .filter((item) => !item.endedAt)
            .map((item) => parseIncidentStatus(item.status))
            .filter(
                (status): status is Exclude<IncidentStatus, "resolved"> =>
                    status !== "resolved",
            );

        return allOpenStatuses.reduce<Exclude<IncidentStatus, "resolved">>(
            (highest, status) =>
                openIncidentStatusRank[status] > openIncidentStatusRank[highest]
                    ? status
                    : highest,
            targetStatus as Exclude<IncidentStatus, "resolved">,
        );
    }

    const openStatuses = items
        .filter((item) => !item.endedAt)
        .map((item) => parseIncidentStatus(item.status))
        .filter(
            (status): status is Exclude<IncidentStatus, "resolved"> =>
                status !== "resolved",
        );

    return openStatuses.reduce<Exclude<IncidentStatus, "resolved">>(
        (highest, status) =>
            openIncidentStatusRank[status] > openIncidentStatusRank[highest]
                ? status
                : highest,
        "investigating",
    );
}

function getMergedStartedAt(items: { startedAt: Date }[]) {
    return new Date(Math.min(...items.map((item) => item.startedAt.getTime())));
}

function getMergedEndedAt(items: { endedAt: Date | null }[]) {
    if (items.some((item) => !item.endedAt)) {
        return null;
    }

    return new Date(
        Math.max(...items.map((item) => item.endedAt?.getTime() ?? 0)),
    );
}

function getMissingIncidentLinkIds(targetIds: string[], allIds: string[]) {
    const targetIdSet = new Set(targetIds);
    const idsToInsert = new Set<string>();

    for (const id of allIds) {
        if (!targetIdSet.has(id)) {
            idsToInsert.add(id);
        }
    }

    return Array.from(idsToInsert);
}

async function assertOrganizationResources(
    organizationId: string,
    monitorIds: string[],
    statusPageIds: string[],
) {
    const [matchingMonitors, matchingStatusPages] = await Promise.all([
        monitorIds.length
            ? db
                  .select({ id: monitor.id })
                  .from(monitor)
                  .where(
                      and(
                          eq(monitor.organizationId, organizationId),
                          inArray(monitor.id, monitorIds),
                      ),
                  )
            : Promise.resolve([]),
        statusPageIds.length
            ? db
                  .select({ id: statusPage.id })
                  .from(statusPage)
                  .where(
                      and(
                          eq(statusPage.organizationId, organizationId),
                          inArray(statusPage.id, statusPageIds),
                      ),
                  )
            : Promise.resolve([]),
    ]);

    if (matchingMonitors.length !== monitorIds.length) {
        throw new ORPCError("BAD_REQUEST", {
            message:
                "One or more monitors do not belong to the active organization",
        });
    }

    if (matchingStatusPages.length !== statusPageIds.length) {
        throw new ORPCError("BAD_REQUEST", {
            message:
                "One or more status pages do not belong to the active organization",
        });
    }
}

async function assertNoOpenIncidentForAlert(item: {
    organizationId: string;
    externalId: string | null;
    externalSource: string | null;
}) {
    if (!item.externalId || !item.externalSource) {
        return;
    }

    const openIncident = await db.query.incident.findFirst({
        where: and(
            eq(incident.organizationId, item.organizationId),
            eq(incident.externalSource, item.externalSource),
            eq(incident.externalId, item.externalId),
            isNull(incident.endedAt),
        ),
        columns: { id: true },
    });

    if (openIncident) {
        throw new ORPCError("CONFLICT", {
            message:
                "This alert already has a newer open incident. Merge the two instead of reopening this one.",
        });
    }
}

export const incidentsRouter = {
    list: protectedProcedure
        .route({
            method: "GET",
            path: "/incidents",
            tags: ["Incident Management"],
            summary: "List incidents",
            description:
                "Retrieve a list of incidents with optional filtering.",
        })
        .input(
            z.object({
                limit: incidentPaginationNumberSchema.optional().default(50),
                offset: incidentPaginationNumberSchema.optional().default(0),
                status: z.enum(["open", "resolved", "all"]).default("all"),
                q: z.string().optional(),
                severity: incidentSeveritySchema.optional(),
                excludeMaintenance: z.boolean().optional(),
                type: z.enum(["manual", "automatic"]).optional(),
                monitorId: z.string().optional(),
                statusPageId: z.string().optional(),
            }),
        )
        .handler(async ({ input, context }) => {
            const filters = [
                eq(
                    incident.organizationId,
                    getActiveOrganizationId(
                        context.session.session.activeOrganizationId,
                    ),
                ),
            ];

            if (input.status === "open") {
                filters.push(isNull(incident.endedAt));
            } else if (input.status === "resolved") {
                filters.push(sql`${incident.endedAt} IS NOT NULL`);
            }

            if (input.q) {
                filters.push(ilike(incident.title, `%${input.q}%`));
            }

            if (input.severity) {
                filters.push(eq(incident.severity, input.severity));
            }

            if (input.excludeMaintenance) {
                filters.push(ne(incident.severity, "maintenance"));
            }

            if (input.type) {
                filters.push(eq(incident.type, input.type));
            }

            if (input.monitorId) {
                filters.push(
                    inArray(
                        incident.id,
                        db
                            .select({ incidentId: incidentMonitor.incidentId })
                            .from(incidentMonitor)
                            .where(
                                eq(incidentMonitor.monitorId, input.monitorId),
                            ),
                    ),
                );
            }

            if (input.statusPageId) {
                filters.push(
                    inArray(
                        incident.id,
                        db
                            .select({
                                incidentId: incidentStatusPage.incidentId,
                            })
                            .from(incidentStatusPage)
                            .where(
                                eq(
                                    incidentStatusPage.statusPageId,
                                    input.statusPageId,
                                ),
                            ),
                    ),
                );
            }

            const [total, items] = await Promise.all([
                db.$count(incident, and(...filters)),
                db.query.incident.findMany({
                    where: and(...filters),
                    limit: input.limit,
                    offset: input.offset,
                    orderBy: [desc(incident.startedAt)],
                    with: {
                        monitors: {
                            with: {
                                monitor: true,
                            },
                        },
                        statusPages: {
                            with: {
                                statusPage: true,
                            },
                        },
                        activities: {
                            limit: 1,
                            orderBy: [desc(incidentActivity.createdAt)],
                        },
                    },
                }),
            ]);

            return {
                items,
                total,
            };
        }),

    get: protectedProcedure
        .route({
            method: "GET",
            path: "/incidents/{id}",
            tags: ["Incident Management"],
            summary: "Get incident",
            description: "Retrieve details of a specific incident.",
        })
        .input(z.object({ id: z.string() }))
        .handler(async ({ input, context }) => {
            const item = await db.query.incident.findFirst({
                where: and(
                    eq(incident.id, input.id),
                    eq(
                        incident.organizationId,
                        getActiveOrganizationId(
                            context.session.session.activeOrganizationId,
                        ),
                    ),
                ),
                with: {
                    monitors: {
                        with: {
                            monitor: true,
                        },
                    },
                    statusPages: {
                        with: {
                            statusPage: true,
                        },
                    },
                    activities: {
                        orderBy: [desc(incidentActivity.createdAt)],
                        with: {
                            user: true,
                        },
                    },
                    organization: true,
                    acknowledgedByUser: true,
                },
            });

            if (!item) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Incident not found",
                });
            }

            return item;
        }),

    create: writeProcedure
        .route({
            method: "POST",
            path: "/incidents",
            tags: ["Incident Management"],
            summary: "Create incident",
            description: "Create a new incident.",
        })
        .input(
            z.object({
                title: z.string().min(1),
                description: z.string().optional(),
                severity: incidentSeveritySchema,
                monitorIds: z.array(z.string()).default([]),
                statusPageIds: z.array(z.string()).default([]),
                startedAt: incidentTimestampSchema.optional(),
                plannedEndAt: incidentTimestampSchema.nullable().optional(),
                endedAt: incidentTimestampSchema.nullable().optional(),
            }),
        )
        .handler(async ({ input, context }) => {
            const id = crypto.randomUUID();
            const now = new Date();
            const startedAt = input.startedAt ?? now;
            const endedAt = input.endedAt ?? null;
            const status = endedAt ? "resolved" : "investigating";
            const organizationId = getActiveOrganizationId(
                context.session.session.activeOrganizationId,
            );

            ensureValidTimeline(startedAt, endedAt, input.plannedEndAt ?? null);
            await assertOrganizationResources(
                organizationId,
                input.monitorIds,
                input.statusPageIds,
            );

            await db.transaction(async (tx) => {
                await tx.insert(incident).values({
                    id,
                    organizationId,
                    title: input.title,
                    description: input.description,
                    severity: input.severity,
                    status,
                    type: "manual",
                    startedAt,
                    plannedEndAt: input.plannedEndAt ?? null,
                    endedAt,
                    createdAt: now,
                    updatedAt: now,
                    resolvedAt: endedAt,
                });

                if (input.monitorIds.length > 0) {
                    await tx.insert(incidentMonitor).values(
                        input.monitorIds.map((mid) => ({
                            incidentId: id,
                            monitorId: mid,
                        })),
                    );
                }

                if (input.statusPageIds.length > 0) {
                    await tx.insert(incidentStatusPage).values(
                        input.statusPageIds.map((statusPageId) => ({
                            incidentId: id,
                            statusPageId,
                        })),
                    );
                }

                await tx.insert(incidentActivity).values({
                    id: crypto.randomUUID(),
                    incidentId: id,
                    message: `Incident created by ${context.session.user.name}`,
                    type: "event",
                    createdAt: now,
                    userId: getAuditUserId(context),
                });

                if (input.statusPageIds.length > 0) {
                    await tx.insert(incidentActivity).values({
                        id: crypto.randomUUID(),
                        incidentId: id,
                        message: `Published to ${input.statusPageIds.length} status page${input.statusPageIds.length === 1 ? "" : "s"}`,
                        type: "event",
                        createdAt: now,
                        userId: getAuditUserId(context),
                    });
                }

                await publishAppEvent(
                    "incident.created",
                    {
                        incidentId: id,
                        organizationId,
                        title: input.title,
                        description: input.description,
                        severity: input.severity,
                    },
                    { tx },
                );
            });

            return { id };
        }),

    update: writeProcedure
        .route({
            method: "PATCH",
            path: "/incidents/{id}",
            tags: ["Incident Management"],
            summary: "Update incident",
            description:
                "Update incident metadata, timeline, monitors, and publishing.",
        })
        .input(incidentUpdateInputSchema)
        .handler(async ({ input, context }) => {
            const organizationId = getActiveOrganizationId(
                context.session.session.activeOrganizationId,
            );
            const existing = await db.query.incident.findFirst({
                where: and(
                    eq(incident.id, input.id),
                    eq(incident.organizationId, organizationId),
                ),
                with: {
                    monitors: true,
                    statusPages: {
                        with: {
                            statusPage: true,
                        },
                    },
                },
            });

            if (!existing) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Incident not found",
                });
            }

            const endedAt = input.endedAt ?? null;
            if (existing.endedAt && !endedAt) {
                await assertNoOpenIncidentForAlert(existing);
            }
            ensureValidTimeline(
                input.startedAt,
                endedAt,
                input.plannedEndAt ?? null,
            );
            await assertOrganizationResources(
                organizationId,
                input.monitorIds,
                input.statusPageIds,
            );

            const nextStatus = deriveStatusForEndedAt(
                existing.status,
                existing.acknowledgedAt,
                endedAt,
            );
            const previousMonitorIds = existing.monitors.map(
                (item) => item.monitorId,
            );
            const previousStatusPageIds = existing.statusPages.map(
                (item) => item.statusPageId,
            );
            const monitorsToAdd = input.monitorIds.filter(
                (id) => !previousMonitorIds.includes(id),
            );
            const monitorsToRemove = previousMonitorIds.filter(
                (id) => !input.monitorIds.includes(id),
            );
            const statusPagesToAdd = input.statusPageIds.filter(
                (id) => !previousStatusPageIds.includes(id),
            );
            const statusPagesToRemove = previousStatusPageIds.filter(
                (id) => !input.statusPageIds.includes(id),
            );
            const activityMessages: string[] = [];

            if (existing.startedAt.getTime() !== input.startedAt.getTime()) {
                activityMessages.push(
                    formatTimelineChange(
                        "Incident start time",
                        existing.startedAt,
                        input.startedAt,
                    ),
                );
            }

            const existingEndedAt = existing.endedAt ?? null;
            if (
                (existingEndedAt?.getTime() ?? null) !==
                (endedAt?.getTime() ?? null)
            ) {
                activityMessages.push(
                    formatTimelineChange(
                        "Incident end time",
                        existingEndedAt,
                        endedAt,
                    ),
                );
            }

            if (statusPagesToAdd.length > 0) {
                activityMessages.push(
                    `Published to ${statusPagesToAdd.length} additional status page${statusPagesToAdd.length === 1 ? "" : "s"}`,
                );
            }

            if (statusPagesToRemove.length > 0) {
                activityMessages.push(
                    `Removed from ${statusPagesToRemove.length} status page${statusPagesToRemove.length === 1 ? "" : "s"}`,
                );
            }

            await db.transaction(async (tx) => {
                await tx
                    .update(incident)
                    .set({
                        title: input.title,
                        description: input.description,
                        severity: input.severity,
                        startedAt: input.startedAt,
                        plannedEndAt: input.plannedEndAt ?? null,
                        endedAt,
                        status: nextStatus,
                        resolvedAt: endedAt,
                        updatedAt: new Date(),
                    })
                    .where(eq(incident.id, input.id));

                if (monitorsToRemove.length > 0) {
                    await tx
                        .delete(incidentMonitor)
                        .where(
                            and(
                                eq(incidentMonitor.incidentId, input.id),
                                inArray(
                                    incidentMonitor.monitorId,
                                    monitorsToRemove,
                                ),
                            ),
                        );
                }

                if (monitorsToAdd.length > 0) {
                    await tx.insert(incidentMonitor).values(
                        monitorsToAdd.map((monitorId) => ({
                            incidentId: input.id,
                            monitorId,
                        })),
                    );
                }

                if (statusPagesToRemove.length > 0) {
                    await tx
                        .delete(incidentStatusPage)
                        .where(
                            and(
                                eq(incidentStatusPage.incidentId, input.id),
                                inArray(
                                    incidentStatusPage.statusPageId,
                                    statusPagesToRemove,
                                ),
                            ),
                        );
                }

                if (statusPagesToAdd.length > 0) {
                    await tx.insert(incidentStatusPage).values(
                        statusPagesToAdd.map((statusPageId) => ({
                            incidentId: input.id,
                            statusPageId,
                        })),
                    );
                }

                if (activityMessages.length > 0) {
                    await tx.insert(incidentActivity).values(
                        activityMessages.map((message) => ({
                            id: crypto.randomUUID(),
                            incidentId: input.id,
                            message,
                            type: "event",
                            createdAt: new Date(),
                            userId: getAuditUserId(context),
                        })),
                    );
                }

                await publishAppEvent(
                    "incident.updated",
                    {
                        incidentId: input.id,
                        organizationId,
                        title: input.title,
                        description: input.description,
                        severity: input.severity,
                    },
                    { tx },
                );
            });

            return { success: true };
        }),

    acknowledge: writeProcedure
        .route({
            method: "POST",
            path: "/incidents/{id}/acknowledge",
            tags: ["Incident Management"],
            summary: "Acknowledge incident",
            description: "Mark an incident as acknowledged.",
        })
        .input(z.object({ id: z.string() }))
        .handler(async ({ input, context }) => {
            const now = new Date();

            const existing = await db.query.incident.findFirst({
                where: and(
                    eq(incident.id, input.id),
                    eq(
                        incident.organizationId,
                        getActiveOrganizationId(
                            context.session.session.activeOrganizationId,
                        ),
                    ),
                ),
            });

            if (!existing) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Incident not found",
                });
            }

            if (existing.acknowledgedAt) {
                return { success: true, message: "Already acknowledged" };
            }

            await db.transaction(async (tx) => {
                await tx
                    .update(incident)
                    .set({
                        status: existing.endedAt ? "resolved" : "identified",
                        acknowledgedAt: now,
                        acknowledgedBy: getAuditUserId(context),
                        updatedAt: now,
                    })
                    .where(eq(incident.id, input.id));

                await tx.insert(incidentActivity).values({
                    id: crypto.randomUUID(),
                    incidentId: input.id,
                    message: `Incident acknowledged by ${context.session.user.name}`,
                    type: "event",
                    createdAt: now,
                    userId: getAuditUserId(context),
                });

                await publishAppEvent(
                    "incident.acknowledged",
                    {
                        incidentId: input.id,
                        organizationId: existing.organizationId,
                        title: existing.title,
                        description: existing.description,
                        severity: existing.severity as any,
                    },
                    { tx },
                );
            });

            return { success: true };
        }),

    resolve: writeProcedure
        .route({
            method: "POST",
            path: "/incidents/{id}/resolve",
            tags: ["Incident Management"],
            summary: "Resolve incident",
            description: "Mark an incident as resolved.",
        })
        .input(z.object({ id: z.string() }))
        .handler(async ({ input, context }) => {
            const now = new Date();

            const existing = await db.query.incident.findFirst({
                where: and(
                    eq(incident.id, input.id),
                    eq(
                        incident.organizationId,
                        getActiveOrganizationId(
                            context.session.session.activeOrganizationId,
                        ),
                    ),
                ),
            });

            if (!existing) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Incident not found",
                });
            }

            if (existing.endedAt) {
                return { success: true, message: "Already resolved" };
            }

            const endedAt = getClosingTime(existing, now);

            await db.transaction(async (tx) => {
                await tx
                    .update(incident)
                    .set({
                        status: "resolved",
                        endedAt,
                        resolvedAt: now,
                        updatedAt: now,
                    })
                    .where(eq(incident.id, input.id));

                await tx.insert(incidentActivity).values({
                    id: crypto.randomUUID(),
                    incidentId: input.id,
                    message: `Incident resolved by ${context.session.user.name}`,
                    type: "event",
                    createdAt: now,
                    userId: getAuditUserId(context),
                });

                await publishAppEvent(
                    "incident.resolved",
                    {
                        incidentId: input.id,
                        organizationId: existing.organizationId,
                        title: existing.title,
                        description: existing.description,
                        severity: existing.severity as any,
                        startedAt: existing.startedAt.toISOString(),
                        resolvedAt: endedAt.toISOString(),
                    },
                    { tx },
                );
            });

            return { success: true };
        }),

    merge: writeProcedure
        .route({
            method: "POST",
            path: "/incidents/{targetIncidentId}/merge",
            tags: ["Incident Management"],
            summary: "Merge incidents",
            description:
                "Merge one or more incidents into a target incident and remove the merged source incidents.",
        })
        .input(mergeIncidentsInputSchema)
        .handler(async ({ input, context }) => {
            const organizationId = getActiveOrganizationId(
                context.session.session.activeOrganizationId,
            );
            const incidentIds = [
                input.targetIncidentId,
                ...input.sourceIncidentIds,
            ];
            const incidents = await db.query.incident.findMany({
                where: and(
                    eq(incident.organizationId, organizationId),
                    inArray(incident.id, incidentIds),
                ),
                with: {
                    monitors: true,
                    statusPages: true,
                },
            });

            if (incidents.length !== incidentIds.length) {
                throw new ORPCError("NOT_FOUND", {
                    message: "One or more incidents were not found",
                });
            }

            const incidentsById = new Map(
                incidents.map((item) => [item.id, item]),
            );
            const target = incidentsById.get(input.targetIncidentId);
            if (!target) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Target incident not found",
                });
            }

            const sourceIncidents = input.sourceIncidentIds.map((id) =>
                incidentsById.get(id),
            );
            if (sourceIncidents.some((item) => !item)) {
                throw new ORPCError("NOT_FOUND", {
                    message: "One or more source incidents were not found",
                });
            }

            const sources = sourceIncidents as NonNullable<
                (typeof sourceIncidents)[number]
            >[];
            const mergedIncidents = [target, ...sources];
            const startedAt = getMergedStartedAt(mergedIncidents);
            const endedAt = getMergedEndedAt(mergedIncidents);
            const severity = getHighestSeverity(mergedIncidents);
            const status = getMergedIncidentStatus(
                target,
                mergedIncidents,
                endedAt,
            );
            const now = new Date();
            const targetMonitorIds = target.monitors.map(
                (item) => item.monitorId,
            );
            const allMonitorIds = mergedIncidents.flatMap((item) =>
                item.monitors.map((monitorLink) => monitorLink.monitorId),
            );
            const targetStatusPageIds = target.statusPages.map(
                (item) => item.statusPageId,
            );
            const allStatusPageIds = mergedIncidents.flatMap((item) =>
                item.statusPages.map(
                    (statusPageLink) => statusPageLink.statusPageId,
                ),
            );
            const monitorLinksToInsert = getMissingIncidentLinkIds(
                targetMonitorIds,
                allMonitorIds,
            ).map((monitorId) => ({
                incidentId: target.id,
                monitorId,
            }));
            const statusPageLinksToInsert = getMissingIncidentLinkIds(
                targetStatusPageIds,
                allStatusPageIds,
            ).map((statusPageId) => ({
                incidentId: target.id,
                statusPageId,
            }));
            const sourceTitles = sources
                .map((source) => source.title)
                .sort((a, b) => a.localeCompare(b));
            const mergedCount = sources.length;

            await db.transaction(async (tx) => {
                if (monitorLinksToInsert.length > 0) {
                    await tx
                        .insert(incidentMonitor)
                        .values(monitorLinksToInsert);
                }

                if (statusPageLinksToInsert.length > 0) {
                    await tx
                        .insert(incidentStatusPage)
                        .values(statusPageLinksToInsert);
                }

                await tx
                    .update(incidentActivity)
                    .set({
                        incidentId: target.id,
                    })
                    .where(
                        inArray(
                            incidentActivity.incidentId,
                            input.sourceIncidentIds,
                        ),
                    );

                await tx.insert(incidentActivity).values({
                    id: crypto.randomUUID(),
                    incidentId: target.id,
                    message: `Merged ${mergedCount} incident${mergedCount === 1 ? "" : "s"} into this incident: ${sourceTitles.join(", ")}`,
                    type: "event",
                    createdAt: now,
                    userId: getAuditUserId(context),
                });

                await tx
                    .delete(incident)
                    .where(inArray(incident.id, input.sourceIncidentIds));

                // After the sources are gone: reopening the target could clash
                // with a source that is open for the same external alert.
                await tx
                    .update(incident)
                    .set({
                        startedAt,
                        endedAt,
                        status,
                        severity,
                        resolvedAt: endedAt,
                        updatedAt: now,
                    })
                    .where(eq(incident.id, target.id));

                await publishAppEvent(
                    "incident.merged",
                    {
                        incidentId: target.id,
                        organizationId,
                        title: target.title,
                        description: target.description,
                        severity,
                        sourceIncidentIds: input.sourceIncidentIds,
                    },
                    { tx },
                );
            });

            return {
                id: target.id,
                mergedIncidentIds: input.sourceIncidentIds,
            };
        }),

    addComment: writeProcedure
        .route({
            method: "POST",
            path: "/incidents/{incidentId}/comments",
            tags: ["incidents"],
            summary: "Add comment",
            description: "Add a comment to an incident.",
        })
        .input(z.object({ incidentId: z.string(), message: z.string().min(1) }))
        .handler(async ({ input, context }) => {
            const now = new Date();
            const existing = await db.query.incident.findFirst({
                where: and(
                    eq(incident.id, input.incidentId),
                    eq(
                        incident.organizationId,
                        getActiveOrganizationId(
                            context.session.session.activeOrganizationId,
                        ),
                    ),
                ),
            });

            if (!existing) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Incident not found",
                });
            }

            await db.transaction(async (tx) => {
                await tx.insert(incidentActivity).values({
                    id: crypto.randomUUID(),
                    incidentId: input.incidentId,
                    message: input.message,
                    type: "comment",
                    createdAt: now,
                    userId: getAuditUserId(context),
                });

                await publishAppEvent(
                    "incident.comment_added",
                    {
                        incidentId: input.incidentId,
                        organizationId: existing.organizationId,
                        title: existing.title,
                        message: input.message,
                        severity: existing.severity as any,
                    },
                    { tx },
                );
            });

            return { success: true };
        }),

    editActivity: writeProcedure
        .route({
            method: "PATCH",
            path: "/incidents/{incidentId}/activities/{activityId}",
            tags: ["incidents"],
            summary: "Edit activity",
            description: "Edit an incident timeline entry.",
        })
        .input(
            z.object({
                incidentId: z.string(),
                activityId: z.string(),
                message: z.string().min(1),
                createdAt: incidentTimestampSchema,
            }),
        )
        .handler(async ({ input, context }) => {
            const activity = await db.query.incidentActivity.findFirst({
                where: and(
                    eq(incidentActivity.id, input.activityId),
                    eq(incidentActivity.incidentId, input.incidentId),
                ),
                with: {
                    incident: true,
                },
            });

            if (
                !activity ||
                activity.incident.organizationId !==
                    getActiveOrganizationId(
                        context.session.session.activeOrganizationId,
                    )
            ) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Activity not found",
                });
            }

            await db
                .update(incidentActivity)
                .set({
                    message: input.message,
                    createdAt: input.createdAt,
                })
                .where(
                    and(
                        eq(incidentActivity.id, input.activityId),
                        eq(incidentActivity.incidentId, input.incidentId),
                    ),
                );

            return { success: true };
        }),

    deleteActivity: writeProcedure
        .route({
            method: "DELETE",
            path: "/incidents/{incidentId}/activities/{activityId}",
            tags: ["incidents"],
            summary: "Delete activity",
            description: "Delete an incident timeline entry.",
        })
        .input(
            z.object({
                incidentId: z.string(),
                activityId: z.string(),
            }),
        )
        .handler(async ({ input, context }) => {
            const activity = await db.query.incidentActivity.findFirst({
                where: and(
                    eq(incidentActivity.id, input.activityId),
                    eq(incidentActivity.incidentId, input.incidentId),
                ),
                with: {
                    incident: {
                        with: { activities: { columns: { id: true } } },
                    },
                },
            });

            if (
                !activity ||
                activity.incident.organizationId !==
                    getActiveOrganizationId(
                        context.session.session.activeOrganizationId,
                    )
            ) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Activity not found",
                });
            }

            if (
                activity.incident.severity === "maintenance" &&
                activity.incident.activities.length <= 1
            ) {
                throw new ORPCError("BAD_REQUEST", {
                    message:
                        "Cannot delete the last update from a maintenance window.",
                });
            }

            await db
                .delete(incidentActivity)
                .where(
                    and(
                        eq(incidentActivity.id, input.activityId),
                        eq(incidentActivity.incidentId, input.incidentId),
                    ),
                );

            return { success: true };
        }),

    delete: writeProcedure
        .route({
            method: "DELETE",
            path: "/incidents/{id}",
            tags: ["Incident Management"],
            summary: "Delete incident",
            description: "Delete a specific incident by ID.",
        })
        .input(z.object({ id: z.string() }))
        .handler(async ({ input, context }) => {
            const existing = await db.query.incident.findFirst({
                where: and(
                    eq(incident.id, input.id),
                    eq(
                        incident.organizationId,
                        getActiveOrganizationId(
                            context.session.session.activeOrganizationId,
                        ),
                    ),
                ),
            });

            if (!existing) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Incident not found",
                });
            }

            await db.transaction(async (tx) => {
                await tx.delete(incident).where(eq(incident.id, input.id));

                await publishAppEvent(
                    "incident.deleted",
                    {
                        incidentId: input.id,
                        organizationId: existing.organizationId,
                        title: existing.title,
                        severity: existing.severity as any,
                    },
                    { tx },
                );
            });

            return { success: true };
        }),
};
