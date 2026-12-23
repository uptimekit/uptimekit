import { ORPCError, os } from "@orpc/server";
import { db } from "@uptimekit/db";
import { member } from "@uptimekit/db/schema/auth";
import { and, eq } from "drizzle-orm";
import { type EvlogOrpcContext, evlog as evlogProcedure } from "evlog/orpc";

export * from "./pkg/integrations/definitions/discord";
export * from "./pkg/integrations/definitions/ntfy";
export * from "./pkg/integrations/definitions/smtp";
export * from "./pkg/integrations/definitions/webhook";
export * from "./pkg/integrations/registry";

import type { Context } from "./context";

export const o = os.$context<Context>();

export const publicProcedure = o.use(
    evlogProcedure<Context & Partial<EvlogOrpcContext>>(),
);

async function getMemberRole(
    userId: string,
    organizationId: string | null | undefined,
) {
    if (!organizationId) {
        return null;
    }

    const record = await db.query.member.findFirst({
        where: and(
            eq(member.userId, userId),
            eq(member.organizationId, organizationId),
        ),
        columns: { role: true },
    });

    return record?.role ?? null;
}

const requireAuth = o.middleware(async ({ context, next }) => {
    if (context.apiKey?.error === "invalid") {
        throw new ORPCError("UNAUTHORIZED", {
            message: "Invalid API key.",
        });
    }

    if (context.apiKey?.error === "not_member") {
        throw new ORPCError("FORBIDDEN", {
            message:
                "API key is not authorized for the requested organization.",
        });
    }

    if (!context.session?.user) {
        throw new ORPCError("UNAUTHORIZED");
    }

    const { session, user } = context.session;
    const memberRole =
        context.authType === "session"
            ? await getMemberRole(session.userId, session.activeOrganizationId)
            : null;

    return next({
        context: {
            ...context,
            memberRole,
            session: {
                user,
                session: {
                    ...session,
                    // Sessions keep their active organization after the member
                    // is removed. API keys are bound to one when verified.
                    activeOrganizationId:
                        context.authType === "apiKey" || memberRole
                            ? session.activeOrganizationId
                            : null,
                },
            },
        },
    });
});

export const protectedProcedure = publicProcedure.use(requireAuth);

export const writeProcedure = protectedProcedure.use(
    async ({ context, next }) => {
        const { session } = context.session;
        if (!session.activeOrganizationId) {
            throw new ORPCError("UNAUTHORIZED", {
                message: "No active organization",
            });
        }

        if (context.authType === "apiKey") {
            return next({ context });
        }

        if (context.memberRole !== "owner" && context.memberRole !== "admin") {
            throw new ORPCError("FORBIDDEN", {
                message: "You don't have permission to perform this action.",
            });
        }

        return next({ context });
    },
);

export const adminProcedure = protectedProcedure.use(
    async ({ context, next }) => {
        if (context.session.user.role !== "admin") {
            throw new ORPCError("FORBIDDEN", {
                message: "Admin access required",
            });
        }
        return next({ context });
    },
);
