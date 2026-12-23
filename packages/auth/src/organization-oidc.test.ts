import { describe, expect, it, vi } from "vitest";

vi.mock("@uptimekit/db", () => ({ db: {} }));

import {
    ensureProviderInAuthContext,
    toGenericOAuthConfig,
} from "./organization-oidc";

const storedProvider = {
    id: "provider",
    clientId: "client",
    clientSecret: "secret",
    discoveryUrl: "https://idp.example.com/.well-known/openid-configuration",
    domains: ["example.com"],
    scopes: ["openid"],
} as Parameters<typeof toGenericOAuthConfig>[0];
const { mapProfileToUser } = toGenericOAuthConfig(storedProvider);

function mapProfile(profile: Record<string, unknown>) {
    return mapProfileToUser?.(
        profile as unknown as Parameters<
            NonNullable<typeof mapProfileToUser>
        >[0],
    );
}

describe("loading organization providers", () => {
    it("replaces a provider whose settings changed and keeps the others", async () => {
        const authorizationHosts: string[] = [];
        vi.stubGlobal("fetch", async (input: Request | URL | string) => {
            const { origin } = new URL(
                input instanceof Request ? input.url : input,
            );
            authorizationHosts.push(origin);
            if (origin === "https://down.example.com") {
                return new Response("", { status: 500 });
            }
            return Response.json({
                authorization_endpoint: `${origin}/authorize`,
                token_endpoint: `${origin}/token`,
            });
        });
        const github = { id: "github" };
        const context = {
            baseURL: "https://status.example.com/api/auth",
            logger: { error: vi.fn() },
            socialProviders: [github],
        } as unknown as Parameters<typeof ensureProviderInAuthContext>[0];
        const at = (host: string) => ({
            ...storedProvider,
            discoveryUrl: `https://${host}/.well-known/openid-configuration`,
        });

        await ensureProviderInAuthContext(context, at("old.example.com"));
        const old = context.socialProviders[1];
        await ensureProviderInAuthContext(context, at("old.example.com"));
        expect(context.socialProviders).toEqual([github, old]);
        expect(authorizationHosts).toHaveLength(1);

        await ensureProviderInAuthContext(context, at("new.example.com"));
        expect(context.socialProviders).toHaveLength(2);
        expect(context.socialProviders[1]).not.toBe(old);

        await ensureProviderInAuthContext(context, at("down.example.com"));
        expect(context.socialProviders).toEqual([github]);
        vi.unstubAllGlobals();
    });
});

describe("organization OIDC profile mapping", () => {
    it.each(["user@other.com", "user@sub.example.com"])(
        "drops %s, which is not on a domain of the provider",
        async (email) => {
            // The key must be present, or the raw profile's email is used.
            expect(
                await mapProfile({ email, email_verified: true }),
            ).toHaveProperty("email", undefined);
        },
    );

    it("keeps an email on a domain of the provider", async () => {
        const user = await mapProfile({ email: "User@Example.com" });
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
