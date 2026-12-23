import { verify } from "@node-rs/argon2";
import { db, statusPage } from "@uptimekit/db";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";
import {
    generateAccessToken,
    getCookieName,
} from "@/status-page/lib/access-token";
import { withEvlog } from "@/status-page/lib/evlog";
import { checkRateLimit, refundRateLimit } from "@/status-page/lib/rate-limit";

// The first forwarded address can be forged, so failures are also counted by the
// last one, which the nearest proxy adds. Visitors can share it behind a CDN,
// hence the higher limit. Never count by page alone: anyone could then lock it.
// shortcut: without a proxy both can be forged, needs the socket address.
const HOP_LIMIT_NAMESPACE = "password-hop";
const MAX_FAILURES_PER_HOP = 100;

function getNearestHop(request: NextRequest) {
    return (
        request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ||
        "unknown"
    );
}

function tooManyAttempts(resetAt: number, remaining: number) {
    return NextResponse.json(
        {
            error: "Too many attempts. Please try again later.",
            resetAt,
        },
        {
            status: 429,
            headers: {
                "Retry-After": String(Math.ceil((resetAt - Date.now()) / 1000)),
                "X-RateLimit-Remaining": String(remaining),
            },
        },
    );
}

async function handlePost(request: NextRequest) {
    try {
        const body = await request.json();
        const { statusPageId, password } = body;

        if (!statusPageId || !password) {
            return NextResponse.json(
                { error: "Missing required fields" },
                { status: 400 },
            );
        }

        // Rate limiting by IP
        const ip =
            request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
            request.headers.get("x-real-ip") ||
            "unknown";
        const rateLimitKey = `${ip}:${statusPageId}`;
        const { allowed, remaining, resetAt } =
            await checkRateLimit(rateLimitKey);

        if (!allowed) {
            return tooManyAttempts(resetAt, remaining);
        }

        // Fetch status page
        const page = await db.query.statusPage.findFirst({
            where: eq(statusPage.id, statusPageId),
            columns: {
                id: true,
                password: true,
                public: true,
            },
        });

        if (!page) {
            return NextResponse.json(
                { error: "Status page not found" },
                { status: 404 },
            );
        }

        if (page.public || !page.password) {
            return NextResponse.json(
                { error: "This page does not require a password" },
                { status: 400 },
            );
        }

        const hopLimitKey = `${getNearestHop(request)}:${page.id}`;
        const hopLimit = await checkRateLimit(hopLimitKey, {
            namespace: HOP_LIMIT_NAMESPACE,
            maxAttempts: MAX_FAILURES_PER_HOP,
        });
        const refundHopLimit = () =>
            refundRateLimit(hopLimitKey, {
                namespace: HOP_LIMIT_NAMESPACE,
                resetAt: hopLimit.resetAt,
            });
        if (!hopLimit.allowed) {
            // Not a failed password, so it must not fill the limit either.
            await refundHopLimit();
            return tooManyAttempts(hopLimit.resetAt, hopLimit.remaining);
        }

        // Verify password
        const isValid = await verify(page.password, password);

        if (!isValid) {
            return NextResponse.json(
                { error: "Invalid password" },
                {
                    status: 401,
                    headers: {
                        "X-RateLimit-Remaining": String(Math.max(0, remaining)),
                    },
                },
            );
        }

        await refundHopLimit();

        // Generate access token and set cookie
        const token = generateAccessToken(statusPageId);
        const cookieName = getCookieName(statusPageId);

        const cookieStore = await cookies();
        cookieStore.set(cookieName, token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "lax",
            maxAge: 24 * 60 * 60, // 24 hours
            path: "/",
        });

        return NextResponse.json({ success: true });
    } catch (error) {
        console.error("Password verification error:", error);
        return NextResponse.json(
            { error: "Internal server error" },
            { status: 500 },
        );
    }
}

export const POST = withEvlog(handlePost);
