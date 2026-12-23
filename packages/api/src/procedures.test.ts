import { call } from "@orpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const findMember = vi.hoisted(() => vi.fn());

vi.mock("@uptimekit/auth", () => ({ auth: { api: {} } }));
vi.mock("@uptimekit/db", () => ({
    db: { query: { member: { findFirst: findMember } } },
}));

import type { Context } from "./context";
import { protectedProcedure, writeProcedure } from "./index";

const readOrganization = protectedProcedure.handler(
    ({ context }) => context.session.session.activeOrganizationId,
);
const writeOrganization = writeProcedure.handler(() => "written");

function createContext(authType: Context["authType"]): Context {
    const now = new Date();
    return {
        apiKey: null,
        authType,
        headers: new Headers(),
        session: {
            session: {
                id: "session-1",
                token: "token",
                userId: "user-1",
                expiresAt: now,
                createdAt: now,
                updatedAt: now,
                activeOrganizationId: "org-1",
            },
            user: {
                id: "user-1",
                name: "User",
                email: "user@example.com",
                emailVerified: true,
                createdAt: now,
                updatedAt: now,
            },
        },
    };
}

describe("organization access", () => {
    beforeEach(() => {
        findMember.mockReset();
    });

    it("drops the active organization once the member is removed", async () => {
        findMember.mockResolvedValue(undefined);
        const context = createContext("session");

        await expect(
            call(readOrganization, undefined, { context }),
        ).resolves.toBeNull();
        await expect(
            call(writeOrganization, undefined, { context }),
        ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    });

    it("lets members read but not write", async () => {
        findMember.mockResolvedValue({ role: "member" });
        const context = createContext("session");

        await expect(
            call(readOrganization, undefined, { context }),
        ).resolves.toBe("org-1");
        await expect(
            call(writeOrganization, undefined, { context }),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("lets owners write", async () => {
        findMember.mockResolvedValue({ role: "owner" });

        await expect(
            call(writeOrganization, undefined, {
                context: createContext("session"),
            }),
        ).resolves.toBe("written");
    });

    it("trusts the organization an API key was verified for", async () => {
        const context = createContext("apiKey");

        await expect(
            call(readOrganization, undefined, { context }),
        ).resolves.toBe("org-1");
        await expect(
            call(writeOrganization, undefined, { context }),
        ).resolves.toBe("written");
        expect(findMember).not.toHaveBeenCalled();
    });
});
