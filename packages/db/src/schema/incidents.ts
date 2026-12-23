import { relations, sql } from "drizzle-orm";
import {
    index,
    pgTable,
    primaryKey,
    text,
    timestamp,
    uniqueIndex,
} from "drizzle-orm/pg-core";
import { organization, user } from "./auth";
import { monitor } from "./monitors";
import { statusPage } from "./status-pages";

// INTERNAL Incidents for team coordination
export const incident = pgTable(
    "incident",
    {
        id: text("id").primaryKey(),
        organizationId: text("organization_id")
            .notNull()
            .references(() => organization.id, { onDelete: "cascade" }),
        title: text("title").notNull(),
        description: text("description"), // Markdown allowed
        status: text("status").notNull(), // 'investigating', 'identified', 'monitoring', 'resolved'
        severity: text("severity").default("major").notNull(), // 'minor', 'major', 'critical', 'maintenance'
        type: text("type").default("manual").notNull(), // 'manual', 'automatic'
        acknowledgedAt: timestamp("acknowledged_at"),
        acknowledgedBy: text("acknowledged_by").references(() => user.id),
        startedAt: timestamp("started_at").defaultNow().notNull(),
        plannedEndAt: timestamp("planned_end_at"),
        endedAt: timestamp("ended_at"),
        createdAt: timestamp("created_at").defaultNow().notNull(),
        updatedAt: timestamp("updated_at")
            .defaultNow()
            .$onUpdate(() => new Date())
            .notNull(),
        resolvedAt: timestamp("resolved_at"),
        externalId: text("external_id"),
        externalSource: text("external_source"),
    },
    (table) => [
        index("incident_organization_idx").on(table.organizationId),
        index("incident_status_idx").on(table.status),
        index("incident_started_at_idx").on(table.startedAt),
        index("incident_ended_at_idx").on(table.endedAt),
        // Only one open incident per alert; a repeat alert opens a new one.
        uniqueIndex("incident_external_unique_idx")
            .on(table.organizationId, table.externalSource, table.externalId)
            .where(
                sql`${table.externalSource} IS NOT NULL AND ${table.externalId} IS NOT NULL AND ${table.endedAt} IS NULL`,
            ),
    ],
);

export const incidentMonitor = pgTable(
    "incident_monitor",
    {
        incidentId: text("incident_id")
            .notNull()
            .references(() => incident.id, { onDelete: "cascade" }),
        monitorId: text("monitor_id")
            .notNull()
            .references(() => monitor.id, { onDelete: "cascade" }),
    },
    (t) => [
        primaryKey({ columns: [t.incidentId, t.monitorId] }),
        index("incident_monitor_incident_idx").on(t.incidentId),
        index("incident_monitor_monitor_idx").on(t.monitorId),
    ],
);

export const incidentStatusPage = pgTable(
    "incident_status_page",
    {
        incidentId: text("incident_id")
            .notNull()
            .references(() => incident.id, { onDelete: "cascade" }),
        statusPageId: text("status_page_id")
            .notNull()
            .references(() => statusPage.id, { onDelete: "cascade" }),
    },
    (t) => [
        primaryKey({ columns: [t.incidentId, t.statusPageId] }),
        index("incident_status_page_incident_idx").on(t.incidentId),
        index("incident_status_page_status_page_idx").on(t.statusPageId),
    ],
);

export const incidentActivity = pgTable(
    "incident_activity",
    {
        id: text("id").primaryKey(),
        incidentId: text("incident_id")
            .notNull()
            .references(() => incident.id, { onDelete: "cascade" }),
        message: text("message").notNull(),
        type: text("type").default("comment").notNull(), // 'comment', 'event'
        createdAt: timestamp("created_at").defaultNow().notNull(),
        userId: text("user_id").references(() => user.id), // Nullable for system events
    },
    (table) => [index("incident_activity_incidentId_idx").on(table.incidentId)],
);

export const incidentRelations = relations(incident, ({ one, many }) => ({
    organization: one(organization, {
        fields: [incident.organizationId],
        references: [organization.id],
    }),
    acknowledgedByUser: one(user, {
        fields: [incident.acknowledgedBy],
        references: [user.id],
    }),
    activities: many(incidentActivity),
    monitors: many(incidentMonitor),
    statusPages: many(incidentStatusPage),
}));

export const incidentMonitorRelations = relations(
    incidentMonitor,
    ({ one }) => ({
        incident: one(incident, {
            fields: [incidentMonitor.incidentId],
            references: [incident.id],
        }),
        monitor: one(monitor, {
            fields: [incidentMonitor.monitorId],
            references: [monitor.id],
        }),
    }),
);

export const incidentActivityRelations = relations(
    incidentActivity,
    ({ one }) => ({
        incident: one(incident, {
            fields: [incidentActivity.incidentId],
            references: [incident.id],
        }),
        user: one(user, {
            fields: [incidentActivity.userId],
            references: [user.id],
        }),
    }),
);

export const incidentStatusPageRelations = relations(
    incidentStatusPage,
    ({ one }) => ({
        incident: one(incident, {
            fields: [incidentStatusPage.incidentId],
            references: [incident.id],
        }),
        statusPage: one(statusPage, {
            fields: [incidentStatusPage.statusPageId],
            references: [statusPage.id],
        }),
    }),
);
