import { ORPCError } from "@orpc/server"; /* manually added ORPCError import */
import { db } from "@uptimekit/db";
import {
    integrationConfig,
    monitorNotification,
} from "@uptimekit/db/schema/integrations";
import { monitor } from "@uptimekit/db/schema/monitors";
import { and, count, eq, getTableColumns } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure, writeProcedure } from "../index";
import {
    assertSafePublicHttpUrl,
    assertSafeWebhookUrl,
    UnsafePublicHttpUrlError,
} from "../lib/safe-url";
import { assertSafeAppriseNotifyUrl } from "../pkg/integrations/definitions/apprise-url";
import { integrationRegistry } from "../pkg/integrations/registry";

export const integrationsRouter = {
    listAvailable: protectedProcedure
        .route({
            method: "GET",
            path: "/integrations/available",
            tags: ["Integration Management"],
            summary: "List available integrations",
            description: "List all supported integration types.",
        })
        .handler(async () => {
            const integrations = integrationRegistry.list();
            return integrations.map((i) => ({
                id: i.id,
                name: i.name,
                type: i.type,
                logo: i.logo,
                description: i.description,
                events: i.events,
            }));
        }),

    listConfigured: writeProcedure
        .route({
            method: "GET",
            path: "/integrations/configured",
            tags: ["Integration Management"],
            summary: "List configured integrations",
            description:
                "List all integrations configured for the organization.",
        })
        .handler(async ({ context }) => {
            const organizationId = context.session.session.activeOrganizationId;
            if (!organizationId) return [];

            return db
                .select({
                    ...getTableColumns(integrationConfig),
                    assignedMonitorCount: count(monitorNotification.monitorId),
                })
                .from(integrationConfig)
                .leftJoin(
                    monitorNotification,
                    eq(
                        monitorNotification.integrationConfigId,
                        integrationConfig.id,
                    ),
                )
                .where(eq(integrationConfig.organizationId, organizationId))
                .groupBy(integrationConfig.id);
        }),

    configure: writeProcedure
        .route({
            method: "POST",
            path: "/integrations/configure",
            tags: ["Integration Management"],
            summary: "Configure integration",
            description: "Create or update an integration configuration.",
        })
        .input(
            z.object({
                id: z.string().optional(),
                name: z.string().trim().min(1),
                type: z.string(),
                config: z.record(z.any(), z.any()), // We accept any JSON, validation happens inside or before
                active: z.boolean().default(true),
                isDefault: z.boolean().default(false),
                enabledEvents: z.array(z.string()).nullable().optional(),
                applyToExistingMonitors: z.boolean().default(false),
            }),
        )
        .handler(async ({ context, input }) => {
            const organizationId = context.session.session.activeOrganizationId;
            if (!organizationId) throw new Error("No organization selected");

            // Server-side validation
            const integrationDef = integrationRegistry.get(input.type);
            if (!integrationDef) {
                throw new ORPCError("BAD_REQUEST", {
                    message: "Invalid integration type",
                });
            }

            if (
                input.enabledEvents?.some(
                    (event) =>
                        event === "integration.test" ||
                        !integrationDef.events.includes(event as any),
                )
            ) {
                throw new ORPCError("BAD_REQUEST", {
                    message: "Unsupported integration event",
                });
            }

            const configResult = integrationDef.configSchema.safeParse(
                input.config,
            );
            if (!configResult.success) {
                throw new ORPCError("BAD_REQUEST", {
                    message:
                        configResult.error.issues[0]?.message ??
                        "Invalid integration configuration",
                });
            }

            const parsedConfig = configResult.data;
            if (input.type === "webhook") {
                try {
                    await assertSafeWebhookUrl(parsedConfig.url);
                } catch (error) {
                    if (error instanceof UnsafePublicHttpUrlError) {
                        throw new ORPCError("BAD_REQUEST", {
                            message: error.message,
                        });
                    }
                    throw error;
                }
            }

            if (input.type === "ntfy") {
                try {
                    await assertSafePublicHttpUrl(parsedConfig.serverUrl, {
                        label: "ntfy server URL",
                    });
                } catch (error) {
                    if (error instanceof UnsafePublicHttpUrlError) {
                        throw new ORPCError("BAD_REQUEST", {
                            message: error.message,
                        });
                    }
                    throw error;
                }
            }

            if (input.type === "apprise") {
                try {
                    await assertSafeAppriseNotifyUrl(parsedConfig.notifyUrl);
                } catch (error) {
                    if (error instanceof UnsafePublicHttpUrlError) {
                        throw new ORPCError("BAD_REQUEST", {
                            message: error.message,
                        });
                    }
                    throw error;
                }
            }

            const notificationId = input.id ?? crypto.randomUUID();

            await db.transaction(async (tx) => {
                if (input.id) {
                    const inputId = input.id;
                    const existing = await tx.query.integrationConfig.findFirst(
                        {
                            where: (t, { eq, and }) =>
                                and(
                                    eq(t.id, inputId),
                                    eq(t.organizationId, organizationId),
                                ),
                        },
                    );

                    if (!existing) {
                        throw new ORPCError("NOT_FOUND", {
                            message: "Integration not found",
                        });
                    }

                    await tx
                        .update(integrationConfig)
                        .set({
                            name: input.name,
                            type: input.type,
                            config: parsedConfig,
                            active: input.active,
                            isDefault: input.isDefault,
                            enabledEvents:
                                input.enabledEvents === undefined
                                    ? existing.enabledEvents
                                    : input.enabledEvents,
                            updatedAt: new Date(),
                        })
                        .where(eq(integrationConfig.id, existing.id));
                } else {
                    await tx.insert(integrationConfig).values({
                        id: notificationId,
                        name: input.name,
                        organizationId,
                        type: input.type,
                        config: parsedConfig,
                        active: input.active,
                        isDefault: input.isDefault,
                        enabledEvents: input.enabledEvents,
                    });
                }

                if (input.applyToExistingMonitors) {
                    const monitors = await tx
                        .select({ id: monitor.id })
                        .from(monitor)
                        .where(eq(monitor.organizationId, organizationId));

                    if (monitors.length > 0) {
                        await tx
                            .insert(monitorNotification)
                            .values(
                                monitors.map((monitorRecord) => ({
                                    monitorId: monitorRecord.id,
                                    integrationConfigId: notificationId,
                                })),
                            )
                            .onConflictDoNothing();
                    }
                }
            });

            return { success: true, id: notificationId };
        }),

    delete: writeProcedure
        .route({
            method: "DELETE",
            path: "/integrations/{id}",
            tags: ["Integration Management"],
            summary: "Delete integration",
            description: "Remove an integration configuration.",
        })
        .input(z.object({ id: z.string() }))
        .handler(async ({ context, input }) => {
            const organizationId = context.session.session.activeOrganizationId;
            if (!organizationId) throw new Error("No organization selected");

            await db
                .delete(integrationConfig)
                .where(
                    and(
                        eq(integrationConfig.id, input.id),
                        eq(integrationConfig.organizationId, organizationId),
                    ),
                );
            return { success: true };
        }),

    toggle: writeProcedure
        .route({
            method: "POST",
            path: "/integrations/{id}/toggle",
            tags: ["integrations"],
            summary: "Toggle integration",
            description: "Enable or disable an integration.",
        })
        .input(z.object({ id: z.string(), active: z.boolean() }))
        .handler(async ({ context, input }) => {
            const organizationId = context.session.session.activeOrganizationId;
            if (!organizationId) throw new Error("No organization selected");

            await db
                .update(integrationConfig)
                .set({ active: input.active })
                .where(
                    and(
                        eq(integrationConfig.id, input.id),
                        eq(integrationConfig.organizationId, organizationId),
                    ),
                );
            return { success: true };
        }),

    test: writeProcedure
        .route({
            method: "POST",
            path: "/integrations/{id}/test",
            tags: ["Integration Management"],
            summary: "Test integration",
            description:
                "Send a test event to verify the integration is working.",
        })
        .input(z.object({ id: z.string() }))
        .handler(async ({ context, input }) => {
            const organizationId = context.session.session.activeOrganizationId;
            if (!organizationId) throw new Error("No organization selected");

            const config = await db.query.integrationConfig.findFirst({
                where: (t, { eq, and }) =>
                    and(
                        eq(t.id, input.id),
                        eq(t.organizationId, organizationId),
                    ),
            });

            if (!config) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Integration not found",
                });
            }

            const integration = integrationRegistry.get(config.type);
            if (!integration) {
                throw new ORPCError("NOT_FOUND", {
                    message: "Integration type not found",
                });
            }

            const testEvent = "integration.test";
            const testPayload = {
                organizationId,
                incidentId: "test-incident-id",
                title: "Test Incident",
                description:
                    "This is a test incident to verify your integration is working correctly.",
                severity: "info",
                status: "investigating",
                createdAt: new Date().toISOString(),
            };

            try {
                if (config.type === "webhook") {
                    await assertSafeWebhookUrl(
                        (config.config as { url: string }).url,
                    );
                }
                await integration.handler(
                    config.config,
                    testEvent,
                    testPayload,
                );
                return {
                    success: true,
                    message: "Test event sent successfully",
                };
            } catch (error: any) {
                const isUrlValidationError =
                    (config.type === "webhook" ||
                        config.type === "ntfy" ||
                        config.type === "apprise") &&
                    error instanceof UnsafePublicHttpUrlError;

                throw new ORPCError(
                    isUrlValidationError
                        ? "BAD_REQUEST"
                        : "INTERNAL_SERVER_ERROR",
                    {
                        message: `Failed to send test event: ${error.message}`,
                    },
                );
            }
        }),
};
