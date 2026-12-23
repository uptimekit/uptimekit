import { ORPCError } from "@orpc/server";
import { db } from "@uptimekit/db";
import { statusPage } from "@uptimekit/db/schema/status-pages";
import {
    statusPageReport,
    statusPageReportMonitor,
    statusPageReportUpdate,
} from "@uptimekit/db/schema/status-updates";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure, writeProcedure } from "../index";
import { getAuditUserId } from "../lib/audit-user";
import { getOrganizationMonitorsOrThrow } from "../lib/organization-monitors";

const reportUpdateOrder = [
    desc(statusPageReportUpdate.createdAt),
    desc(statusPageReportUpdate.id),
];

export const statusUpdatesRouter = {
    list: protectedProcedure
        .route({
            method: "GET",
            path: "/status-pages/{statusPageId}/reports",
            tags: ["Status Page Management"],
            summary: "List reports",
            description: "List incident reports for a status page.",
        })
        .input(
            z.object({
                statusPageId: z.string(),
            }),
        )
        .handler(async ({ input, context }) => {
            const activeOrganizationId =
                context.session.session.activeOrganizationId;

            if (!activeOrganizationId) {
                throw new ORPCError("UNAUTHORIZED", {
                    message: "No active organization",
                });
            }

            // Verify ownership of the status page
            const page = await db.query.statusPage.findFirst({
                where: and(
                    eq(statusPage.id, input.statusPageId),
                    eq(statusPage.organizationId, activeOrganizationId),
                ),
            });

            if (!page) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Status page not found",
                });
            }

            const reports = await db.query.statusPageReport.findMany({
                where: eq(statusPageReport.statusPageId, input.statusPageId),
                orderBy: [desc(statusPageReport.createdAt)],
                with: {
                    updates: {
                        orderBy: reportUpdateOrder,
                    },
                    affectedMonitors: true,
                },
            });

            return reports;
        }),

    get: protectedProcedure
        .route({
            method: "GET",
            path: "/status-pages/{statusPageId}/reports/{reportId}",
            tags: ["Status Page Management"],
            summary: "Get report",
            description: "Get details of a specific incident report.",
        })
        .input(
            z.object({
                statusPageId: z.string(),
                reportId: z.string(),
            }),
        )
        .handler(async ({ input, context }) => {
            const activeOrganizationId =
                context.session.session.activeOrganizationId;

            if (!activeOrganizationId) {
                throw new ORPCError("UNAUTHORIZED", {
                    message: "No active organization",
                });
            }

            // Verify ownership of the status page
            const page = await db.query.statusPage.findFirst({
                where: and(
                    eq(statusPage.id, input.statusPageId),
                    eq(statusPage.organizationId, activeOrganizationId),
                ),
            });

            if (!page) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Status page not found",
                });
            }

            const report = await db.query.statusPageReport.findFirst({
                where: and(
                    eq(statusPageReport.id, input.reportId),
                    eq(statusPageReport.statusPageId, input.statusPageId),
                ),
                with: {
                    updates: {
                        orderBy: reportUpdateOrder,
                    },
                    affectedMonitors: true,
                },
            });

            if (!report) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Report not found",
                });
            }

            return report;
        }),

    create: writeProcedure
        .route({
            method: "POST",
            path: "/status-pages/{statusPageId}/reports",
            tags: ["Status Page Management"],
            summary: "Create report",
            description: "Create a new incident report for a status page.",
        })
        .input(
            z.object({
                statusPageId: z.string(),
                title: z.string().min(1),
                status: z.enum([
                    "investigating",
                    "identified",
                    "monitoring",
                    "resolved",
                ]),
                severity: z.enum(["minor", "major", "critical", "maintenance"]),
                message: z.string().min(1), // First update message
                monitors: z
                    .array(
                        z.object({
                            id: z.string(),
                            status: z.string(),
                        }),
                    )
                    .default([]),
            }),
        )
        .handler(async ({ input, context }) => {
            const activeOrganizationId =
                context.session.session.activeOrganizationId;

            if (!activeOrganizationId) {
                throw new ORPCError("UNAUTHORIZED", {
                    message: "No active organization",
                });
            }

            const page = await db.query.statusPage.findFirst({
                where: and(
                    eq(statusPage.id, input.statusPageId),
                    eq(statusPage.organizationId, activeOrganizationId),
                ),
            });

            if (!page) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Status page not found",
                });
            }

            const reportId = crypto.randomUUID();
            await getOrganizationMonitorsOrThrow(
                activeOrganizationId,
                input.monitors.map((m) => m.id),
            );

            const now = new Date();

            await db.transaction(async (tx) => {
                await tx.insert(statusPageReport).values({
                    id: reportId,
                    statusPageId: input.statusPageId,
                    title: input.title,
                    status: input.status,
                    severity: input.severity,
                    createdAt: now,
                    updatedAt: now,
                    resolvedAt: input.status === "resolved" ? now : null,
                });

                await tx.insert(statusPageReportUpdate).values({
                    id: crypto.randomUUID(),
                    reportId: reportId,
                    message: input.message,
                    status: input.status,
                    createdAt: now,
                    userId: getAuditUserId(context),
                });

                if (input.monitors.length > 0) {
                    await tx.insert(statusPageReportMonitor).values(
                        input.monitors.map((m) => ({
                            reportId,
                            monitorId: m.id,
                            status: m.status,
                        })),
                    );
                }
            });

            return { id: reportId };
        }),

    addUpdate: writeProcedure
        .route({
            method: "POST",
            path: "/status-pages/{statusPageId}/reports/{reportId}/updates",
            tags: ["Status Page Management"],
            summary: "Add report update",
            description: "Add a new update to an incident report.",
        })
        .input(
            z.object({
                statusPageId: z.string(),
                reportId: z.string(),
                message: z.string().min(1),
                status: z.enum([
                    "investigating",
                    "identified",
                    "monitoring",
                    "resolved",
                ]),
                monitors: z
                    .array(
                        z.object({
                            id: z.string(),
                            status: z.string(),
                        }),
                    )
                    .default([]),
            }),
        )
        .handler(async ({ input, context }) => {
            const activeOrganizationId =
                context.session.session.activeOrganizationId;

            if (!activeOrganizationId) {
                throw new ORPCError("UNAUTHORIZED", {
                    message: "No active organization",
                });
            }

            const page = await db.query.statusPage.findFirst({
                where: and(
                    eq(statusPage.id, input.statusPageId),
                    eq(statusPage.organizationId, activeOrganizationId),
                ),
            });

            if (!page) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Status page not found",
                });
            }

            const report = await db.query.statusPageReport.findFirst({
                where: and(
                    eq(statusPageReport.id, input.reportId),
                    eq(statusPageReport.statusPageId, input.statusPageId),
                ),
            });

            if (!report) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Report not found",
                });
            }

            await getOrganizationMonitorsOrThrow(
                activeOrganizationId,
                input.monitors.map((m) => m.id),
            );

            const now = new Date();

            await db.transaction(async (tx) => {
                // 1. Create the new update record
                await tx.insert(statusPageReportUpdate).values({
                    id: crypto.randomUUID(),
                    reportId: input.reportId,
                    message: input.message,
                    status: input.status,
                    createdAt: now,
                    userId: getAuditUserId(context),
                });

                const [latestUpdate] = await tx
                    .select({
                        status: statusPageReportUpdate.status,
                        createdAt: statusPageReportUpdate.createdAt,
                    })
                    .from(statusPageReportUpdate)
                    .where(eq(statusPageReportUpdate.reportId, input.reportId))
                    .orderBy(...reportUpdateOrder)
                    .limit(1);

                if (!latestUpdate) {
                    throw new ORPCError("INTERNAL_SERVER_ERROR", {
                        message: "Report has no updates",
                    });
                }

                // 2. Keep the parent status derived from the newest update.
                await tx
                    .update(statusPageReport)
                    .set({
                        status: latestUpdate.status,
                        updatedAt: now,
                        resolvedAt:
                            latestUpdate.status === "resolved"
                                ? latestUpdate.createdAt
                                : null,
                    })
                    .where(eq(statusPageReport.id, input.reportId));

                // 3. Update monitor statuses (delete existing for this report and re-insert to handle changes/removals easier, or just upsert)
                // For simplicity and correctness with the UI "which monitors are affected", we can delete all for this report and re-insert.
                // However, if we want to keep history of *which monitors were affected originally*, deleting might be bad if we want to show "Affected Services" on the public page.
                // Based on the UI, it seems we are defining "Current Affected Services".
                // So if I resolve a service, I might want to keep it in the list but mark it as Resolved.
                // Users will send the full list of currently affected services and their statuses.
                if (input.monitors.length > 0) {
                    // We will upsert or simple delete-insert for this report ID to ensure `status` is updated.
                    // Let's delete current mappings and re-insert to be safe and simple.
                    await tx
                        .delete(statusPageReportMonitor)
                        .where(
                            eq(
                                statusPageReportMonitor.reportId,
                                input.reportId,
                            ),
                        );

                    await tx.insert(statusPageReportMonitor).values(
                        input.monitors.map((m) => ({
                            reportId: input.reportId,
                            monitorId: m.id,
                            status: m.status,
                        })),
                    );
                }
            });

            return { success: true };
        }),

    editUpdate: writeProcedure
        .route({
            method: "PATCH",
            path: "/status-pages/{statusPageId}/updates/{updateId}",
            tags: ["Status Page Management"],
            summary: "Edit report update",
            description: "Edit an existing report update.",
        })
        .input(
            z.object({
                statusPageId: z.string(),
                updateId: z.string(),
                message: z.string().min(1),
                status: z.enum([
                    "investigating",
                    "identified",
                    "monitoring",
                    "resolved",
                ]),
                monitors: z
                    .array(
                        z.object({
                            id: z.string(),
                            status: z.string(),
                        }),
                    )
                    .default([]),
            }),
        )
        .handler(async ({ input, context }) => {
            const activeOrganizationId =
                context.session.session.activeOrganizationId;

            if (!activeOrganizationId) {
                throw new ORPCError("UNAUTHORIZED", {
                    message: "No active organization",
                });
            }

            // Verify ownership via status page lookup
            const page = await db.query.statusPage.findFirst({
                where: and(
                    eq(statusPage.id, input.statusPageId),
                    eq(statusPage.organizationId, activeOrganizationId),
                ),
            });

            if (!page) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Status page not found",
                });
            }

            const update = await db.query.statusPageReportUpdate.findFirst({
                where: eq(statusPageReportUpdate.id, input.updateId),
                with: {
                    report: true,
                },
            });

            if (!update) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Update not found",
                });
            }

            if (update.report.statusPageId !== input.statusPageId) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Update does not belong to this status page",
                });
            }

            await getOrganizationMonitorsOrThrow(
                activeOrganizationId,
                input.monitors.map((m) => m.id),
            );

            const now = new Date();

            await db.transaction(async (tx) => {
                // 1. Update the update record
                await tx
                    .update(statusPageReportUpdate)
                    .set({
                        message: input.message,
                        status: input.status,
                    })
                    .where(eq(statusPageReportUpdate.id, input.updateId));

                const [latestUpdate] = await tx
                    .select({
                        status: statusPageReportUpdate.status,
                        createdAt: statusPageReportUpdate.createdAt,
                    })
                    .from(statusPageReportUpdate)
                    .where(eq(statusPageReportUpdate.reportId, update.reportId))
                    .orderBy(...reportUpdateOrder)
                    .limit(1);

                if (!latestUpdate) {
                    throw new ORPCError("INTERNAL_SERVER_ERROR", {
                        message: "Report has no updates",
                    });
                }

                // 2. Keep the parent status derived from the newest update.
                await tx
                    .update(statusPageReport)
                    .set({
                        status: latestUpdate.status,
                        updatedAt: now,
                        resolvedAt:
                            latestUpdate.status === "resolved"
                                ? latestUpdate.createdAt
                                : null,
                    })
                    .where(eq(statusPageReport.id, update.reportId));

                // 3. Update monitor statuses
                await tx
                    .delete(statusPageReportMonitor)
                    .where(
                        eq(statusPageReportMonitor.reportId, update.reportId),
                    );

                if (input.monitors.length > 0) {
                    await tx.insert(statusPageReportMonitor).values(
                        input.monitors.map((m) => ({
                            reportId: update.reportId,
                            monitorId: m.id,
                            status: m.status,
                        })),
                    );
                }
            });

            return { success: true };
        }),

    deleteUpdate: writeProcedure
        .route({
            method: "DELETE",
            path: "/status-pages/{statusPageId}/updates/{updateId}",
            tags: ["Status Page Management"],
            summary: "Delete report update",
            description: "Delete a status update.",
        })
        .input(
            z.object({
                statusPageId: z.string(),
                updateId: z.string(),
            }),
        )
        .handler(async ({ input, context }) => {
            const activeOrganizationId =
                context.session.session.activeOrganizationId;

            if (!activeOrganizationId) {
                throw new ORPCError("UNAUTHORIZED", {
                    message: "No active organization",
                });
            }

            // Verify ownership via status page lookup
            const page = await db.query.statusPage.findFirst({
                where: and(
                    eq(statusPage.id, input.statusPageId),
                    eq(statusPage.organizationId, activeOrganizationId),
                ),
            });

            if (!page) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Status page not found",
                });
            }

            const update = await db.query.statusPageReportUpdate.findFirst({
                where: eq(statusPageReportUpdate.id, input.updateId),
                with: {
                    report: true,
                },
            });

            if (!update) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Update not found",
                });
            }

            if (update.report.statusPageId !== input.statusPageId) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Update does not belong to this status page",
                });
            }

            // Check if this is the last update
            const updateCount = await db.query.statusPageReportUpdate.findMany({
                where: eq(statusPageReportUpdate.reportId, update.reportId),
            });

            if (updateCount.length <= 1) {
                throw new ORPCError("BAD_REQUEST", {
                    message:
                        "Cannot delete the last update. Delete the entire report instead.",
                });
            }

            await db.transaction(async (tx) => {
                await tx
                    .delete(statusPageReportUpdate)
                    .where(eq(statusPageReportUpdate.id, input.updateId));

                const [latestUpdate] = await tx
                    .select({
                        status: statusPageReportUpdate.status,
                        createdAt: statusPageReportUpdate.createdAt,
                    })
                    .from(statusPageReportUpdate)
                    .where(eq(statusPageReportUpdate.reportId, update.reportId))
                    .orderBy(...reportUpdateOrder)
                    .limit(1);

                if (!latestUpdate) {
                    throw new ORPCError("INTERNAL_SERVER_ERROR", {
                        message: "Report has no updates",
                    });
                }

                await tx
                    .update(statusPageReport)
                    .set({
                        status: latestUpdate.status,
                        updatedAt: new Date(),
                        resolvedAt:
                            latestUpdate.status === "resolved"
                                ? latestUpdate.createdAt
                                : null,
                    })
                    .where(eq(statusPageReport.id, update.reportId));
            });

            return { success: true };
        }),

    deleteReport: writeProcedure
        .route({
            method: "DELETE",
            path: "/status-pages/{statusPageId}/reports/{reportId}",
            tags: ["Status Page Management"],
            summary: "Delete report",
            description: "Delete an entire status report and all its updates.",
        })
        .input(
            z.object({
                statusPageId: z.string(),
                reportId: z.string(),
            }),
        )
        .handler(async ({ input, context }) => {
            const activeOrganizationId =
                context.session.session.activeOrganizationId;

            if (!activeOrganizationId) {
                throw new ORPCError("UNAUTHORIZED", {
                    message: "No active organization",
                });
            }

            // Verify ownership via status page lookup
            const page = await db.query.statusPage.findFirst({
                where: and(
                    eq(statusPage.id, input.statusPageId),
                    eq(statusPage.organizationId, activeOrganizationId),
                ),
            });

            if (!page) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Status page not found",
                });
            }

            const report = await db.query.statusPageReport.findFirst({
                where: and(
                    eq(statusPageReport.id, input.reportId),
                    eq(statusPageReport.statusPageId, input.statusPageId),
                ),
            });

            if (!report) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Report not found",
                });
            }

            // Delete the report (cascade will delete updates and monitor associations)
            await db
                .delete(statusPageReport)
                .where(eq(statusPageReport.id, input.reportId));

            return { success: true };
        }),
};
