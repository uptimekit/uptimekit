import { NextRequest } from "next/server";
import { beforeEach, expect, it, vi } from "vitest";

const buckets = vi.hoisted(() => new Map<string, number>());

vi.mock("@node-rs/argon2", () => ({
    verify: async (_hash: string, password: string) => password === "correct",
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: vi.fn() }) }));
vi.mock("@uptimekit/db", () => ({
    db: {
        query: {
            statusPage: {
                findFirst: async () => ({
                    id: "page",
                    password: "hash",
                    public: false,
                }),
            },
        },
    },
    statusPage: { id: "id" },
}));
vi.mock("@/status-page/lib/evlog", () => ({
    withEvlog: (handler: unknown) => handler,
}));
vi.mock("@/status-page/lib/access-token", () => ({
    generateAccessToken: () => "token",
    getCookieName: () => "cookie",
}));
vi.mock("@/status-page/lib/rate-limit", () => ({
    checkRateLimit: async (
        id: string,
        options: { namespace?: string; maxAttempts?: number } = {},
    ) => {
        const key = `${options.namespace}:${id}`;
        const attempts = (buckets.get(key) ?? 0) + 1;
        buckets.set(key, attempts);
        return {
            allowed: attempts <= (options.maxAttempts ?? 5),
            remaining: 0,
            resetAt: Date.now(),
        };
    },
    refundRateLimit: async (id: string, window: { namespace: string }) => {
        const key = `${window.namespace}:${id}`;
        buckets.set(key, (buckets.get(key) ?? 0) - 1);
    },
}));

import { POST } from "./route";

async function attempt(password: string, forwardedFor: string) {
    const response = await (
        POST as (request: NextRequest) => Promise<Response>
    )(
        new NextRequest("https://status.example.com/status/api/verify", {
            method: "POST",
            headers: { "x-forwarded-for": forwardedFor },
            body: JSON.stringify({ statusPageId: "page", password }),
        }),
    );
    return response.status;
}

beforeEach(() => buckets.clear());

it("stops guesses with forged addresses without locking other visitors", async () => {
    for (let i = 0; i < 100; i++) {
        expect(await attempt("wrong", `10.0.0.${i}, 198.51.100.1`)).toBe(401);
    }

    expect(await attempt("wrong", "10.0.1.1, 198.51.100.1")).toBe(429);
    expect(await attempt("correct", "203.0.113.7")).toBe(200);
});

it("does not count correct passwords", async () => {
    for (let i = 0; i < 150; i++) {
        expect(await attempt("correct", `10.0.0.${i}, 198.51.100.1`)).toBe(200);
    }
});
