import { beforeEach, describe, expect, it, vi } from "vitest";

const findProvider = vi.hoisted(() => vi.fn());

vi.mock("@uptimekit/db", () => ({
    db: { query: { organizationOidcProvider: { findFirst: findProvider } } },
}));

import { toGenericOAuthConfig } from "./organization-oidc";

const { mapProfileToUser } = toGenericOAuthConfig({
    id: "provider",
    clientId: "client",
    clientSecret: "secret",
    discoveryUrl: "https://idp.example.com/.well-known/openid-configuration",
    scopes: ["openid"],
} as Parameters<typeof toGenericOAuthConfig>[0]);

describe("organization OIDC profile mapping", () => {
    beforeEach(() => {
        findProvider.mockResolvedValue({ domains: ["example.com"] });
    });

    it.each([
        ["user@other.com", ["example.com"]],
        ["user@sub.example.com", ["example.com"]],
        ["user@example.com", []],
    ])("drops %s when the provider covers %j", async (email, domains) => {
        findProvider.mockResolvedValue({ domains });

        const user = await mapProfileToUser?.({
            email,
            emailVerified: true,
        } as Parameters<NonNullable<typeof mapProfileToUser>>[0]);

        // The key must be present, or the raw profile's email is used instead.
        expect(user).toHaveProperty("email", undefined);
    });

    it("keeps an email on a covered domain", async () => {
        const user = await mapProfileToUser?.({
            email: "User@Example.com",
        } as Parameters<NonNullable<typeof mapProfileToUser>>[0]);

        expect(user?.email).toBe("user@example.com");
    });

    it.each([
        [{ email_verified: true }, true],
        [{ email_verified: "true" }, true],
        [{ emailVerified: true }, true],
        [{ email_verified: false }, false],
        [{ email_verified: "false" }, false],
        [{ email_verified: "false", emailVerified: true }, false],
        [{}, false],
    ])("maps %j to emailVerified %s", async (claims, emailVerified) => {
        const user = await mapProfileToUser?.({
            email: "user@example.com",
            ...claims,
        } as Parameters<NonNullable<typeof mapProfileToUser>>[0]);

        expect(user?.emailVerified).toBe(emailVerified);
    });
});
