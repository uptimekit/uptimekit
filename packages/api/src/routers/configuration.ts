import { ORPCError } from "@orpc/server";
import { db } from "@uptimekit/db";
import { organization } from "@uptimekit/db/schema/auth";
import {
    CONFIG_DEFAULTS,
    configuration,
} from "@uptimekit/db/schema/configuration";
import { integrationConfig } from "@uptimekit/db/schema/integrations";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { adminProcedure } from "../index";
import { integrationRegistry } from "../pkg/integrations/registry";

export const configurationRouter = {
    list: adminProcedure
        .route({
            method: "GET",
            path: "/configuration",
            tags: ["Configuration"],
            summary: "List all configuration settings",
            description:
                "Retrieve all instance configuration settings. Admin only.",
        })
        .handler(async () => {
            const items = await db.query.configuration.findMany();

            // Merge with defaults - database values take precedence
            const dbMap = new Map(items.map((i) => [i.key, i]));
            const mergedItems = Object.entries(CONFIG_DEFAULTS).map(
                ([key, defaultValue]) => {
                    const dbItem = dbMap.get(key);
                    if (dbItem) {
                        return dbItem;
                    }
                    return {
                        id: `default-${key}`,
                        key,
                        value: defaultValue,
                        createdAt: null,
                        updatedAt: null,
                    };
                },
            );

            // Add any extra items from DB that aren't in defaults
            for (const item of items) {
                if (!Object.hasOwn(CONFIG_DEFAULTS, item.key)) {
                    mergedItems.push(item);
                }
            }

            return { items: mergedItems };
        }),

    get: adminProcedure
        .route({
            method: "GET",
            path: "/configuration/{key}",
            tags: ["Configuration"],
            summary: "Get configuration value",
            description:
                "Retrieve a specific configuration value by key. Admin only.",
        })
        .input(z.object({ key: z.string() }))
        .handler(async ({ input }) => {
            const item = await db.query.configuration.findFirst({
                where: eq(configuration.key, input.key),
            });

            if (!item) {
                throw new ORPCError("NOT_FOUND", {
                    message: `Configuration key "${input.key}" not found`,
                });
            }

            return item;
        }),

    set: adminProcedure
        .route({
            method: "PUT",
            path: "/configuration/{key}",
            tags: ["Configuration"],
            summary: "Set configuration value",
            description: "Create or update a configuration value. Admin only.",
        })
        .input(z.object({ key: z.string(), value: z.string() }))
        .handler(async ({ input }) => {
            const existing = await db.query.configuration.findFirst({
                where: eq(configuration.key, input.key),
            });

            if (existing) {
                const [updated] = await db
                    .update(configuration)
                    .set({ value: input.value })
                    .where(eq(configuration.key, input.key))
                    .returning();
                return updated;
            }

            const [created] = await db
                .insert(configuration)
                .values({
                    id: crypto.randomUUID(),
                    key: input.key,
                    value: input.value,
                })
                .returning();

            return created;
        }),

    delete: adminProcedure
        .route({
            method: "DELETE",
            path: "/configuration/{key}",
            tags: ["Configuration"],
            summary: "Delete configuration value",
            description:
                "Remove a configuration value (reset to default). Admin only.",
        })
        .input(z.object({ key: z.string() }))
        .handler(async ({ input }) => {
            const existing = await db.query.configuration.findFirst({
                where: eq(configuration.key, input.key),
            });

            if (!existing) {
                throw new ORPCError("NOT_FOUND", {
                    message: `Configuration key "${input.key}" not found`,
                });
            }

            await db
                .delete(configuration)
                .where(eq(configuration.key, input.key));
            return { success: true };
        }),

    listNotificationChannels: adminProcedure
        .route({
            method: "GET",
            path: "/configuration/notification-channels",
            tags: ["Configuration"],
            summary: "List notification channels for instance alerts",
            description:
                "Retrieve active export notification channels across organizations. Admin only.",
        })
        .handler(async () => {
            const rows = await db
                .select({
                    id: integrationConfig.id,
                    name: integrationConfig.name,
                    type: integrationConfig.type,
                    organizationName: organization.name,
                })
                .from(integrationConfig)
                .innerJoin(
                    organization,
                    eq(integrationConfig.organizationId, organization.id),
                )
                .where(eq(integrationConfig.active, true))
                .orderBy(asc(organization.name), asc(integrationConfig.name));

            return {
                items: rows.filter(
                    (row) =>
                        integrationRegistry.get(row.type)?.type === "export",
                ),
            };
        }),
};
