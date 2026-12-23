import { randomUUID } from "node:crypto";
import { db } from "@uptimekit/db";
import * as schema from "@uptimekit/db/schema/auth";
import {
    APIError,
    createAuthEndpoint,
    createAuthMiddleware,
} from "better-auth/api";
import { genericOAuth } from "better-auth/plugins";
import type { GenericOAuthConfig } from "better-auth/plugins/generic-oauth";
import type { BetterAuthPlugin } from "better-auth/types";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

const ORGANIZATION_OIDC_PROVIDER_PREFIX = "organization-oidc-";

export const DEFAULT_ORGANIZATION_OIDC_SCOPES = [
    "openid",
    "email",
    "profile",
] as const;

type OrganizationOidcProvider =
    typeof schema.organizationOidcProvider.$inferSelect;
type AuthContext = Parameters<NonNullable<BetterAuthPlugin["onRequest"]>>[1];

export const organizationOidcOAuthConfigs: GenericOAuthConfig[] = [];

export function normalizeOidcIssuer(issuer: string) {
    return issuer.trim().replace(/\/+$/, "");
}

export function getOidcDiscoveryUrl(
    issuer: string,
    discoveryUrl?: string | null,
) {
    const normalizedDiscoveryUrl = discoveryUrl?.trim().replace(/\/+$/, "");
    if (normalizedDiscoveryUrl) {
        return normalizedDiscoveryUrl;
    }

    return `${normalizeOidcIssuer(issuer)}/.well-known/openid-configuration`;
}

export function normalizeOidcDomains(domains: string[]) {
    return Array.from(
        new Set(
            domains
                .map((domain) => domain.trim().toLowerCase().replace(/^@/, ""))
                .filter(Boolean),
        ),
    ).sort();
}

export function normalizeOidcScopes(scopes: string[]) {
    return Array.from(
        new Set(
            [...DEFAULT_ORGANIZATION_OIDC_SCOPES, ...scopes]
                .map((scope) => scope.trim())
                .filter(Boolean),
        ),
    );
}

export function getOrganizationOidcProviderId(providerId: string) {
    return `${ORGANIZATION_OIDC_PROVIDER_PREFIX}${providerId}`;
}

export function getProviderIdFromOrganizationOidcProviderId(
    providerId: string,
) {
    if (!providerId.startsWith(ORGANIZATION_OIDC_PROVIDER_PREFIX)) {
        return null;
    }

    return providerId.slice(ORGANIZATION_OIDC_PROVIDER_PREFIX.length) || null;
}

function getEmailDomain(email: string) {
    const domain = email.trim().toLowerCase().split("@").at(1);
    return domain || null;
}

function getStringProfileValue(
    profile: Record<string, unknown>,
    key: string,
): string | undefined {
    const value = profile[key];
    return typeof value === "string" && value.trim() ? value : undefined;
}

export function toGenericOAuthConfig(
    provider: OrganizationOidcProvider,
): GenericOAuthConfig {
    const providerId = getOrganizationOidcProviderId(provider.id);

    return {
        providerId,
        clientId: provider.clientId,
        clientSecret: provider.clientSecret,
        discoveryUrl: provider.discoveryUrl,
        scopes: provider.scopes,
        pkce: true,
        mapProfileToUser: (profile) => {
            const claimedEmail = getStringProfileValue(profile, "email");
            const domain = claimedEmail && getEmailDomain(claimedEmail);
            // Without an email Better Auth rejects the sign-in, so a provider
            // can only vouch for the domains it was set up for.
            const email =
                domain &&
                normalizeOidcDomains(provider.domains).includes(domain)
                    ? claimedEmail
                    : undefined;
            const name =
                getStringProfileValue(profile, "name") ??
                getStringProfileValue(profile, "preferred_username") ??
                email ??
                "OIDC User";
            // Some IdPs send the claim as a string, so "false" must not read as verified.
            const emailVerified =
                profile.email_verified ?? profile.emailVerified;

            return {
                email: email?.toLowerCase(),
                emailVerified:
                    emailVerified === true || emailVerified === "true",
                name,
                image: getStringProfileValue(profile, "picture"),
            };
        },
        overrideUserInfo: true,
    };
}

function upsertGenericOAuthConfig(provider: OrganizationOidcProvider) {
    const config = toGenericOAuthConfig(provider);
    const existingIndex = organizationOidcOAuthConfigs.findIndex(
        (existingConfig) => existingConfig.providerId === config.providerId,
    );

    if (existingIndex >= 0) {
        organizationOidcOAuthConfigs[existingIndex] = config;
    } else {
        organizationOidcOAuthConfigs.push(config);
    }

    return config.providerId;
}

const loadedProviderSettings = new WeakMap<object, string>();

function getProviderSettingsKey(provider: OrganizationOidcProvider) {
    return JSON.stringify([
        provider.clientId,
        provider.clientSecret,
        provider.discoveryUrl,
        provider.domains,
        provider.scopes,
    ]);
}

/** Load the provider, replacing one that was built from older settings. */
export async function ensureProviderInAuthContext(
    context: AuthContext,
    provider: OrganizationOidcProvider,
) {
    const config = toGenericOAuthConfig(provider);
    const settingsKey = getProviderSettingsKey(provider);
    const isLoaded = context.socialProviders.some(
        (candidate) =>
            candidate.id === config.providerId &&
            loadedProviderSettings.get(candidate) === settingsKey,
    );
    if (isLoaded) {
        return;
    }

    const initialized = await genericOAuth({ config: [config] }).init({
        ...context,
        socialProviders: [],
    });
    const loaded = initialized.context?.socialProviders?.find(
        (candidate) => candidate.id === config.providerId,
    );

    // Even when loading failed, the retired settings must not be used again.
    const others = context.socialProviders.filter(
        (candidate) => candidate.id !== config.providerId,
    );
    if (loaded) {
        loadedProviderSettings.set(loaded, settingsKey);
        others.push(loaded);
    }
    context.socialProviders.splice(0, Number.POSITIVE_INFINITY, ...others);
}

async function getProviderById(providerId: string) {
    const provider = await db.query.organizationOidcProvider.findFirst({
        where: and(
            eq(schema.organizationOidcProvider.id, providerId),
            eq(schema.organizationOidcProvider.enabled, true),
        ),
    });

    return provider ?? null;
}

export async function getOrganizationOidcProviderForEmail(email: string) {
    const domain = getEmailDomain(email);
    if (!domain) {
        return null;
    }

    const providers = await db
        .select({
            id: schema.organizationOidcProvider.id,
            organizationId: schema.organizationOidcProvider.organizationId,
            name: schema.organizationOidcProvider.name,
            enabled: schema.organizationOidcProvider.enabled,
            allowPasswordLogin:
                schema.organizationOidcProvider.allowPasswordLogin,
            issuer: schema.organizationOidcProvider.issuer,
            discoveryUrl: schema.organizationOidcProvider.discoveryUrl,
            clientId: schema.organizationOidcProvider.clientId,
            clientSecret: schema.organizationOidcProvider.clientSecret,
            domains: schema.organizationOidcProvider.domains,
            scopes: schema.organizationOidcProvider.scopes,
            createdAt: schema.organizationOidcProvider.createdAt,
            updatedAt: schema.organizationOidcProvider.updatedAt,
            organizationName: schema.organization.name,
        })
        .from(schema.organizationOidcProvider)
        .innerJoin(
            schema.organization,
            eq(
                schema.organizationOidcProvider.organizationId,
                schema.organization.id,
            ),
        )
        .where(eq(schema.organizationOidcProvider.enabled, true));

    return (
        providers.find((provider) =>
            normalizeOidcDomains(provider.domains).includes(domain),
        ) ?? null
    );
}

export async function getOrganizationIdForOidcProviderId(
    betterAuthProviderId: string,
) {
    const providerId =
        getProviderIdFromOrganizationOidcProviderId(betterAuthProviderId);
    if (!providerId) {
        return null;
    }

    const [provider] = await db
        .select({
            organizationId: schema.organizationOidcProvider.organizationId,
        })
        .from(schema.organizationOidcProvider)
        .where(eq(schema.organizationOidcProvider.id, providerId))
        .limit(1);

    return provider?.organizationId ?? null;
}

export function getOrganizationOidcProviderIdFromContext(
    context: unknown,
): string | null {
    const endpointContext = context as
        | {
              body?: { provider?: unknown; providerId?: unknown };
              params?: { id?: unknown; providerId?: unknown };
          }
        | null
        | undefined;

    const providerId =
        endpointContext?.params?.providerId ??
        endpointContext?.body?.provider ??
        endpointContext?.body?.providerId ??
        endpointContext?.params?.id;

    return typeof providerId === "string" &&
        getProviderIdFromOrganizationOidcProviderId(providerId)
        ? providerId
        : null;
}

export async function getOrganizationIdFromOidcContext(context: unknown) {
    const providerId = getOrganizationOidcProviderIdFromContext(context);
    if (!providerId) {
        return null;
    }

    return getOrganizationIdForOidcProviderId(providerId);
}

export async function ensureOrganizationOidcMembership(
    userId: string,
    organizationId: string,
) {
    const [existingMember] = await db
        .select({ id: schema.member.id })
        .from(schema.member)
        .where(
            and(
                eq(schema.member.userId, userId),
                eq(schema.member.organizationId, organizationId),
            ),
        )
        .limit(1);

    if (existingMember) {
        return;
    }

    await db.insert(schema.member).values({
        id: randomUUID(),
        organizationId,
        userId,
        role: "member",
        createdAt: new Date(),
    });
}

async function getProviderIdFromOAuthRequest(
    request: Request,
    basePath: string,
) {
    const { pathname } = new URL(request.url);
    const authPath = pathname.startsWith(basePath)
        ? pathname.slice(basePath.length) || "/"
        : pathname;

    if (authPath.startsWith("/callback/")) {
        return decodeURIComponent(authPath.slice("/callback/".length));
    }

    if (authPath !== "/sign-in/social" || request.method !== "POST") {
        return null;
    }

    try {
        const body = (await request.clone().json()) as {
            provider?: unknown;
            providerId?: unknown;
        };
        const provider = body.provider ?? body.providerId;
        return typeof provider === "string" ? provider : null;
    } catch {
        return null;
    }
}

export function isPasswordLoginAllowed(provider: {
    allowPasswordLogin: boolean;
}) {
    // Break-glass for self-hosters: lets everyone back in when the IdP is down.
    return (
        provider.allowPasswordLogin ||
        process.env.AUTH_FORCE_PASSWORD_LOGIN === "true"
    );
}

async function assertPasswordLoginAllowed(email: unknown) {
    if (typeof email !== "string") {
        return;
    }

    const provider = await getOrganizationOidcProviderForEmail(email);
    if (!provider || isPasswordLoginAllowed(provider)) {
        return;
    }

    // Instance admins stay exempt so they can always fix a broken SSO setup.
    const [existingUser] = await db
        .select({ role: schema.user.role })
        .from(schema.user)
        .where(eq(schema.user.email, email.trim().toLowerCase()))
        .limit(1);
    if (existingUser?.role === "admin") {
        return;
    }

    throw new APIError("FORBIDDEN", {
        message: `Password sign-in is disabled for this domain. Continue with ${provider.name}.`,
    });
}

export function organizationOidcPlugin(): BetterAuthPlugin {
    return {
        id: "organization-oidc",
        endpoints: {
            lookupOrganizationOidcProvider: createAuthEndpoint(
                "/organization-oidc/lookup",
                {
                    method: "POST",
                    body: z.object({
                        email: z.string().email(),
                    }),
                },
                async (ctx) => {
                    const provider = await getOrganizationOidcProviderForEmail(
                        ctx.body.email,
                    );

                    if (!provider) {
                        return ctx.json({ hasProvider: false });
                    }

                    const providerId = upsertGenericOAuthConfig(provider);

                    return ctx.json({
                        hasProvider: true,
                        allowPasswordLogin: isPasswordLoginAllowed(provider),
                        providerId,
                        providerName: provider.name,
                        organizationId: provider.organizationId,
                        organizationName: provider.organizationName,
                    });
                },
            ),
        },
        onRequest: async (request, ctx) => {
            const basePath = new URL(ctx.baseURL).pathname.replace(/\/$/, "");
            const providerId = await getProviderIdFromOAuthRequest(
                request,
                basePath,
            );

            if (!providerId) {
                return;
            }

            const organizationProviderId =
                getProviderIdFromOrganizationOidcProviderId(providerId);
            if (!organizationProviderId) {
                return;
            }

            const provider = await getProviderById(organizationProviderId);
            if (!provider) {
                throw new APIError("NOT_FOUND", {
                    message: "OIDC provider not found",
                });
            }

            upsertGenericOAuthConfig(provider);
            await ensureProviderInAuthContext(ctx, provider);
        },
        hooks: {
            before: [
                {
                    matcher: (ctx) =>
                        ctx.path === "/sign-in/email" ||
                        ctx.path === "/sign-up/email",
                    handler: createAuthMiddleware(async (ctx) => {
                        await assertPasswordLoginAllowed(ctx.body?.email);
                    }),
                },
            ],
        },
        rateLimit: [
            {
                pathMatcher: (path) => path === "/organization-oidc/lookup",
                window: 60,
                max: 20,
            },
        ],
    };
}
