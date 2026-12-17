import { createRouterClient } from "@orpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const dbMocks = vi.hoisted(() => {
    const values = vi.fn(async (_row: unknown) => undefined);
    const tx = {
        insert: vi.fn(() => ({ values })),
        query: {
            integrationConfig: {
                findFirst: vi.fn(),
            },
        },
        update: vi.fn(),
        select: vi.fn(),
    };
    const transaction = vi.fn(async (callback: (tx: any) => unknown) =>
        callback(tx),
    );

    return {
        db: { transaction },
        transaction,
        tx,
        values,
    };
});

vi.mock("@uptimekit/db", () => ({
    db: dbMocks.db,
}));

import { appriseIntegration } from "../pkg/integrations/definitions/apprise";
import { integrationRegistry } from "../pkg/integrations/registry";
import { integrationsRouter } from "./integrations";

integrationRegistry.register(appriseIntegration);

function createClient() {
    return createRouterClient(
        { integrations: integrationsRouter },
        {
            context: {
                apiKey: null,
                authType: "apiKey",
                headers: new Headers(),
                session: {
                    session: {
                        id: "session-1",
                        token: "token",
                        userId: "user-1",
                        activeOrganizationId: "org-1",
                        expiresAt: new Date(),
                        createdAt: new Date(),
                        updatedAt: new Date(),
                    },
                    user: {
                        id: "user-1",
                        name: "Test User",
                        email: "test@example.com",
                        emailVerified: true,
                        createdAt: new Date(),
                        updatedAt: new Date(),
                    },
                },
            } as never,
        },
    );
}

describe("integrations router", () => {
    beforeEach(() => {
        dbMocks.values.mockClear();
        dbMocks.transaction.mockClear();
    });

    it("saves Apprise integrations with non-HTTP notify URLs", async () => {
        const client = createClient();

        await expect(
            client.integrations.configure({
                name: "Slack via Apprise",
                type: "apprise",
                config: {
                    notifyUrl: "slack://TokenA/TokenB/TokenC/#channel",
                },
                active: true,
                isDefault: false,
                applyToExistingMonitors: false,
            }),
        ).resolves.toEqual(
            expect.objectContaining({
                success: true,
                id: expect.any(String),
            }),
        );

        expect(dbMocks.transaction).toHaveBeenCalledTimes(1);
        expect(dbMocks.values).toHaveBeenCalledWith(
            expect.objectContaining({
                organizationId: "org-1",
                type: "apprise",
                config: {
                    notifyUrl: "slack://TokenA/TokenB/TokenC/#channel",
                },
            }),
        );
    });

    it("rejects Apprise notify URLs targeting private HTTP hosts", async () => {
        const client = createClient();

        await expect(
            client.integrations.configure({
                name: "Unsafe Apprise",
                type: "apprise",
                config: { notifyUrl: "http://127.0.0.1:5432/" },
                active: true,
                isDefault: false,
                applyToExistingMonitors: false,
            }),
        ).rejects.toThrow(
            "apprise notify URL cannot target private IP addresses",
        );

        expect(dbMocks.transaction).not.toHaveBeenCalled();
    });
});
