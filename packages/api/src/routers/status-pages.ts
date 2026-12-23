import { ORPCError } from "@orpc/server";
import {
    beaconLookSchema,
    newStatusPageThemeId,
    statusPageThemeIds,
    uppiesAnnouncementColors,
    uppiesCorners,
    uppiesFonts,
    uppiesSurfaces,
} from "@uptimekit/config/status-page-themes";
import { db } from "@uptimekit/db";
import { monitor } from "@uptimekit/db/schema/monitors";
import {
    statusPage,
    statusPageGroup,
    statusPageLink,
    statusPageMonitor,
} from "@uptimekit/db/schema/status-pages";
import { statusPageEmailSubscribers } from "@uptimekit/db/schema/status-updates";
import { and, asc, desc, eq, ilike, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure, writeProcedure } from "../index";
import { hashPassword } from "../lib/password";
import { normalizeStatusPageDomain } from "../lib/status-page-domain";
import {
    MAX_LINKED_STATUS_PAGES,
    normalizeLinkedStatusPageIds,
} from "../lib/status-page-links";
import { subscribersRouter } from "./subscribers";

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

async function getValidatedLinkedStatusPageIds({
    statusPageId,
    organizationId,
    linkedIds,
}: {
    statusPageId: string;
    organizationId: string;
    linkedIds: string[];
}) {
    const uniqueIds = normalizeLinkedStatusPageIds(linkedIds, statusPageId);
    if (uniqueIds.length === 0) {
        return uniqueIds;
    }

    // Only pages from the same organization, otherwise any page id could be linked and its status exposed
    const ownedCount = await db.$count(
        statusPage,
        and(
            inArray(statusPage.id, uniqueIds),
            eq(statusPage.organizationId, organizationId),
        ),
    );

    if (ownedCount !== uniqueIds.length) {
        throw new ORPCError("BAD_REQUEST", {
            message: "Linked status pages must belong to this organization",
        });
    }

    return uniqueIds;
}

export const statusPagesRouter = {
    list: protectedProcedure
        .route({
            method: "GET",
            path: "/status-pages",
            tags: ["Status Page Management"],
            summary: "List status pages",
            description:
                "Retrieve a list of status pages with optional searching and filtering.",
        })
        .input(
            z
                .object({
                    q: z.string().optional(),
                    public: z.boolean().optional(),
                    limit: z.number().default(50),
                    offset: z.number().default(0),
                })
                .optional(),
        )
        .handler(async ({ input, context }) => {
            const filters = [
                eq(
                    statusPage.organizationId,
                    getActiveOrganizationId(
                        context.session.session.activeOrganizationId,
                    ),
                ),
            ];

            if (input?.q) {
                filters.push(ilike(statusPage.name, `%${input.q}%`));
            }

            if (input?.public !== undefined) {
                filters.push(eq(statusPage.public, input.public));
            }

            const [pages, total] = await Promise.all([
                db
                    .select()
                    .from(statusPage)
                    .where(and(...filters))
                    .orderBy(desc(statusPage.createdAt))
                    .limit(input?.limit || 50)
                    .offset(input?.offset || 0),
                db.$count(statusPage, and(...filters)),
            ]);

            const pageIds = pages.map((page) => page.id);
            const [monitorCounts, subscriberCounts] =
                pageIds.length > 0
                    ? await Promise.all([
                          db
                              .select({
                                  statusPageId: statusPageMonitor.statusPageId,
                                  count: sql<number>`count(*)`.mapWith(Number),
                              })
                              .from(statusPageMonitor)
                              .where(
                                  inArray(
                                      statusPageMonitor.statusPageId,
                                      pageIds,
                                  ),
                              )
                              .groupBy(statusPageMonitor.statusPageId),
                          db
                              .select({
                                  statusPageId:
                                      statusPageEmailSubscribers.statusPageId,
                                  count: sql<number>`count(*)`.mapWith(Number),
                              })
                              .from(statusPageEmailSubscribers)
                              .where(
                                  inArray(
                                      statusPageEmailSubscribers.statusPageId,
                                      pageIds,
                                  ),
                              )
                              .groupBy(statusPageEmailSubscribers.statusPageId),
                      ])
                    : [[], []];
            const monitorCountByPageId = new Map(
                monitorCounts.map(({ statusPageId, count }) => [
                    statusPageId,
                    count,
                ]),
            );
            const subscriberCountByPageId = new Map(
                subscriberCounts.map(({ statusPageId, count }) => [
                    statusPageId,
                    count,
                ]),
            );
            const items = pages.map((page) => {
                const { password, ...pageData } = page;
                return {
                    ...pageData,
                    hasPassword: !!password,
                    monitorsCount: monitorCountByPageId.get(page.id) ?? 0,
                    subscribers: subscriberCountByPageId.get(page.id) ?? 0,
                };
            });

            return {
                items,
                total,
            };
        }),

    create: writeProcedure
        .route({
            method: "POST",
            path: "/status-pages",
            tags: ["Status Page Management"],
            summary: "Create status page",
            description: "Create a new status page.",
        })
        .input(
            z.object({
                name: z.string().min(1),
                slug: z.string().min(1),
                isPrivate: z.boolean().default(false),
            }),
        )
        .handler(async ({ input, context }) => {
            // Check for duplicate slug globally or per org? Usually globally for subdomains.
            const existing = await db.query.statusPage.findFirst({
                where: eq(statusPage.slug, input.slug),
            });

            if (existing) {
                throw new ORPCError("CONFLICT", {
                    message: "Slug already taken",
                });
            }

            const [newPage] = await db
                .insert(statusPage)
                .values({
                    id: crypto.randomUUID(),
                    name: input.name,
                    slug: input.slug,
                    organizationId: getActiveOrganizationId(
                        context.session.session.activeOrganizationId,
                    ),
                    public: !input.isPrivate,
                    design: { theme: "dark", themeId: newStatusPageThemeId },
                })
                .returning();

            return newPage;
        }),

    get: protectedProcedure
        .route({
            method: "GET",
            path: "/status-pages/{id}",
            tags: ["Status Page Management"],
            summary: "Get status page",
            description: "Retrieve details of a specific status page.",
        })
        .input(z.object({ id: z.string() }))
        .handler(async ({ input, context }) => {
            const page = await db.query.statusPage.findFirst({
                where: and(
                    eq(statusPage.id, input.id),
                    eq(
                        statusPage.organizationId,
                        getActiveOrganizationId(
                            context.session.session.activeOrganizationId,
                        ),
                    ),
                ),
            });

            if (!page) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Status page not found",
                });
            }

            const links = await db
                .select({ id: statusPage.id, name: statusPage.name })
                .from(statusPageLink)
                .innerJoin(
                    statusPage,
                    eq(statusPage.id, statusPageLink.linkedStatusPageId),
                )
                .where(eq(statusPageLink.statusPageId, page.id))
                .orderBy(asc(statusPageLink.order));

            const { password, ...pageData } = page;
            return {
                ...pageData,
                hasPassword: !!password,
                linkedStatusPages: links,
            };
        }),

    update: writeProcedure
        .route({
            method: "PATCH",
            path: "/status-pages/{id}",
            tags: ["Status Page Management"],
            summary: "Update status page",
            description: "Update the configuration of a status page.",
        })
        .input(
            z.object({
                id: z.string(),
                name: z.string().optional(),
                slug: z.string().optional(),
                domain: z.string().optional().nullable(),
                websiteUrl: z.string().optional().nullable(),
                design: z
                    .object({
                        themeId: z.enum(statusPageThemeIds).optional(),
                        logoUrl: z.string().optional(),
                        websiteUrl: z.string().optional(),
                        contactUrl: z.string().optional(),
                        theme: z.enum(["light", "dark", "system"]).optional(),
                        headerLayout: z
                            .enum(["vertical", "horizontal"])
                            .optional(),
                        barStyle: z
                            .enum(["normal", "length", "signal"])
                            .optional(),
                        barDays: z
                            .union([
                                z.literal(30),
                                z.literal(60),
                                z.literal(90),
                            ])
                            .optional(),
                        percentDigits: z.number().optional().default(2),
                        defaultSectionCollapsible: z.boolean().optional(),
                        defaultSectionCollapsed: z.boolean().optional(),
                        faviconUrl: z.string().optional(),
                        customCss: z.string().max(50_000).optional(),
                        beacon: beaconLookSchema.optional(),
                        uppies: z
                            .object({
                                accentHue: z.number().int().min(0).max(360),
                                surface: z.enum(uppiesSurfaces),
                                corners: z.enum(uppiesCorners),
                                font: z.enum(uppiesFonts),
                                showStatusIcon: z.boolean(),
                                tagline: z.string().max(200),
                                footerText: z.string().max(500),
                                announcement: z.string().max(1000),
                                announcementColor: z.enum(
                                    uppiesAnnouncementColors,
                                ),
                                navLinks: z.string().max(2000),
                            })
                            .optional(),
                    })
                    .optional(),
                description: z.string().optional(),
                public: z.boolean().optional(),
                password: z
                    .string()
                    .min(6, "Password must be at least 6 characters")
                    .optional()
                    .nullable(),
                linkedStatusPageIds: z
                    .array(z.string())
                    .max(MAX_LINKED_STATUS_PAGES)
                    .optional(),
            }),
        )
        .handler(async ({ input, context }) => {
            const organizationId = getActiveOrganizationId(
                context.session.session.activeOrganizationId,
            );
            const existing = await db.query.statusPage.findFirst({
                where: and(
                    eq(statusPage.id, input.id),
                    eq(statusPage.organizationId, organizationId),
                ),
            });

            if (!existing) {
                throw new ORPCError("NOT_FOUND");
            }

            const linkedStatusPageIds = input.linkedStatusPageIds
                ? await getValidatedLinkedStatusPageIds({
                      statusPageId: existing.id,
                      organizationId,
                      linkedIds: input.linkedStatusPageIds,
                  })
                : undefined;

            // If updating slug, check uniqueness
            if (input.slug && input.slug !== existing.slug) {
                const slugTaken = await db.query.statusPage.findFirst({
                    where: eq(statusPage.slug, input.slug),
                });
                if (slugTaken)
                    throw new ORPCError("CONFLICT", {
                        message: "Slug already taken",
                    });
            }

            let normalizedDomain: string | null | undefined;
            if (input.domain !== undefined) {
                try {
                    normalizedDomain = normalizeStatusPageDomain(input.domain);
                } catch (error) {
                    throw new ORPCError("BAD_REQUEST", {
                        message:
                            error instanceof Error
                                ? error.message
                                : "Custom domain must be a valid domain name",
                    });
                }
            }

            if (normalizedDomain && normalizedDomain !== existing.domain) {
                const domainTaken = await db.query.statusPage.findFirst({
                    where: eq(statusPage.domain, normalizedDomain),
                });

                if (domainTaken && domainTaken.id !== existing.id) {
                    throw new ORPCError("CONFLICT", {
                        message: "Custom domain already taken",
                    });
                }
            }

            // Merge design
            const currentDesign = (existing.design as any) || {};
            const newDesign = input.design
                ? { ...currentDesign, ...input.design }
                : currentDesign;
            if (newDesign.defaultSectionCollapsible === false) {
                newDesign.defaultSectionCollapsed = false;
            }

            // Handle password: hash if provided, clear if page is public
            let passwordHash: string | null | undefined;
            if (input.public === true) {
                // Setting to public, clear password
                passwordHash = null;
            } else if (input.password) {
                // New password provided, hash it
                passwordHash = await hashPassword(input.password);
            } else if (input.password === null) {
                // Explicitly clearing password
                passwordHash = null;
            }

            await db.transaction(async (tx) => {
                await tx
                    .update(statusPage)
                    .set({
                        name: input.name,
                        slug: input.slug,
                        domain: normalizedDomain,
                        description: input.description,
                        public: input.public,
                        design: newDesign,
                        ...(passwordHash !== undefined && {
                            password: passwordHash,
                        }),
                    })
                    .where(eq(statusPage.id, input.id));

                if (!linkedStatusPageIds) {
                    return;
                }

                await tx
                    .delete(statusPageLink)
                    .where(eq(statusPageLink.statusPageId, existing.id));

                if (linkedStatusPageIds.length > 0) {
                    await tx.insert(statusPageLink).values(
                        linkedStatusPageIds.map(
                            (linkedStatusPageId, order) => ({
                                statusPageId: existing.id,
                                linkedStatusPageId,
                                order,
                            }),
                        ),
                    );
                }
            });

            return { success: true };
        }),

    // Structure management
    getStructure: protectedProcedure
        .route({
            method: "GET",
            path: "/status-pages/{id}/structure",
            tags: ["Status Page Management"],
            summary: "Get structure",
            description: "Get the layout structure of a status page.",
        })
        .input(z.object({ id: z.string() }))
        .handler(async ({ input, context }) => {
            const existing = await db.query.statusPage.findFirst({
                where: and(
                    eq(statusPage.id, input.id),
                    eq(
                        statusPage.organizationId,
                        getActiveOrganizationId(
                            context.session.session.activeOrganizationId,
                        ),
                    ),
                ),
            });
            if (!existing) throw new ORPCError("NOT_FOUND");

            // Fetch groups
            const groups = await db.query.statusPageGroup.findMany({
                where: eq(statusPageGroup.statusPageId, input.id),
                orderBy: asc(statusPageGroup.order),
                with: {
                    monitors: {
                        orderBy: asc(statusPageMonitor.order),
                        with: {
                            monitor: true,
                        },
                    },
                },
            });

            return {
                groups: groups.map((g) => ({
                    id: g.id,
                    name: g.name,
                    collapsible: g.collapsible,
                    defaultCollapsed: g.defaultCollapsed,
                    monitors: g.monitors.map((m) => ({
                        id: m.monitor.id,
                        name: m.monitor.name,
                        type: m.monitor.type,
                        style: (m.style as "history" | "status") || "history",
                        displayName: m.displayName,
                        description: m.description,
                    })),
                })),
            };
        }),

    updateStructure: writeProcedure
        .route({
            method: "PUT",
            path: "/status-pages/{id}/structure",
            tags: ["Status Page Management"],
            summary: "Update structure",
            description: "Update the layout structure of a status page.",
        })
        .input(
            z.object({
                id: z.string(),
                groups: z.array(
                    z.object({
                        id: z.string().optional(),
                        name: z.string(),
                        collapsible: z.boolean().optional().default(true),
                        defaultCollapsed: z.boolean().optional().default(false),
                        monitors: z.array(
                            z.object({
                                id: z.string(),
                                style: z
                                    .enum(["history", "status"])
                                    .default("history"),
                                displayName: z.string().optional().nullable(),
                                description: z.string().optional().nullable(),
                            }),
                        ),
                    }),
                ),
            }),
        )
        .handler(async ({ input, context }) => {
            const existing = await db.query.statusPage.findFirst({
                where: and(
                    eq(statusPage.id, input.id),
                    eq(
                        statusPage.organizationId,
                        getActiveOrganizationId(
                            context.session.session.activeOrganizationId,
                        ),
                    ),
                ),
            });
            if (!existing) throw new ORPCError("NOT_FOUND");

            const monitorIds = [
                ...new Set(
                    input.groups.flatMap((group) =>
                        group.monitors.map((m) => m.id),
                    ),
                ),
            ];
            const monitorTypes =
                monitorIds.length > 0
                    ? await db
                          .select({ id: monitor.id, type: monitor.type })
                          .from(monitor)
                          .where(
                              and(
                                  eq(
                                      monitor.organizationId,
                                      existing.organizationId,
                                  ),
                                  inArray(monitor.id, monitorIds),
                              ),
                          )
                    : [];
            const monitorTypeById = new Map(
                monitorTypes.map((monitorRecord) => [
                    monitorRecord.id,
                    monitorRecord.type,
                ]),
            );

            await db.transaction(async (tx) => {
                await tx
                    .delete(statusPageGroup)
                    .where(eq(statusPageGroup.statusPageId, input.id));
                await tx
                    .delete(statusPageMonitor)
                    .where(eq(statusPageMonitor.statusPageId, input.id));

                for (const [gIndex, group] of input.groups.entries()) {
                    const groupId = crypto.randomUUID();
                    await tx.insert(statusPageGroup).values({
                        id: groupId,
                        statusPageId: input.id,
                        name: group.name,
                        order: gIndex,
                        collapsible: group.collapsible,
                        defaultCollapsed: group.collapsible
                            ? group.defaultCollapsed
                            : false,
                    });

                    if (group.monitors.length > 0) {
                        await tx.insert(statusPageMonitor).values(
                            group.monitors.map((m, mIndex) => ({
                                statusPageId: input.id,
                                monitorId: m.id,
                                groupId: groupId,
                                order: mIndex,
                                style:
                                    monitorTypeById.get(m.id) === "instatus"
                                        ? "status"
                                        : m.style,
                                displayName: m.displayName?.trim() || null,
                                description: m.description || null,
                            })),
                        );
                    }
                }
            });

            return { success: true };
        }),

    delete: writeProcedure
        .route({
            method: "DELETE",
            path: "/status-pages/{id}",
            tags: ["Status Page Management"],
            summary: "Delete status page",
            description: "Delete a specific status page by ID.",
        })
        .input(z.object({ id: z.string() }))
        .handler(async ({ input, context }) => {
            const existing = await db.query.statusPage.findFirst({
                where: and(
                    eq(statusPage.id, input.id),
                    eq(
                        statusPage.organizationId,
                        getActiveOrganizationId(
                            context.session.session.activeOrganizationId,
                        ),
                    ),
                ),
            });

            if (!existing) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Status page not found",
                });
            }

            await db.delete(statusPage).where(eq(statusPage.id, input.id));

            return { success: true };
        }),

    subscribers: subscribersRouter,
};
