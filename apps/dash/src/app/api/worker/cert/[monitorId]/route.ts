import { publishAppEvent } from "@uptimekit/api/lib/events";
import { authenticateWorker, isAuthError } from "@uptimekit/api/pkg/worker";
import { db } from "@uptimekit/db";
import { monitor } from "@uptimekit/db/schema/monitors";
import { sslCertificateNotification } from "@uptimekit/db/schema/ssl-notifications";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { withEvlog } from "@/lib/evlog";
import { shouldSendSslNotification } from "@/lib/ssl-notification";

interface CertificateInfo {
    domain: string;
    issuer: string;
    validFrom: string;
    validTo: string;
    daysUntilExpiry: number;
    isValid: boolean;
    error?: string;
}

/**
 * Handle POST requests from worker agents reporting an SSL certificate's status for a specific monitor and emit notifications when appropriate.
 *
 * Attempts worker authentication, validates the target monitor, parses and validates the JSON payload containing certificate info, respects the monitor's SSL-check configuration and notification threshold, updates or inserts a last-notified record if a notification should be sent, emits a "monitor.ssl.expiring" event with certificate and monitor metadata when notifying, and returns a compact JSON status object.
 *
 * @param request - The incoming HTTP request carrying the certificate report JSON
 * @param params - An object whose `monitorId` route parameter identifies the target monitor
 * @returns A NextResponse with a JSON body. On success the body includes `success`, `notified`, `threshold`, `daysUntilExpiry`, and `nextNotificationIn` when applicable. On error the body includes an `error` message and an appropriate HTTP status (e.g., authentication failure, monitor not found, invalid JSON, or missing required fields).
 */
async function handlePost(
    request: Request,
    { params }: { params: Promise<{ monitorId: string }> },
) {
    const authResult = await authenticateWorker(request);

    if (isAuthError(authResult)) {
        return NextResponse.json(
            { error: authResult.error },
            { status: authResult.status },
        );
    }

    const { monitorId } = await params;

    const monitorRecord = await db.query.monitor.findFirst({
        where: eq(monitor.id, monitorId),
    });

    if (!monitorRecord) {
        return NextResponse.json(
            { error: "Monitor not found" },
            { status: 404 },
        );
    }

    let body: CertificateInfo;
    try {
        body = await request.json();
    } catch {
        return NextResponse.json(
            { error: "Invalid JSON body" },
            { status: 400 },
        );
    }

    if (!body.domain || body.daysUntilExpiry === undefined) {
        return NextResponse.json(
            { error: "Missing required fields: domain, daysUntilExpiry" },
            { status: 400 },
        );
    }

    const config = monitorRecord.config as {
        checkSsl?: boolean;
        sslCertExpiryNotificationDays?: number;
    };

    const checkSsl = config.checkSsl ?? true;
    const notificationThreshold = config.sslCertExpiryNotificationDays ?? 30;

    if (!checkSsl) {
        return NextResponse.json({
            success: true,
            message: "SSL checking disabled for this monitor",
        });
    }

    const lastNotification =
        await db.query.sslCertificateNotification.findFirst({
            where: and(
                eq(sslCertificateNotification.monitorId, monitorId),
                eq(sslCertificateNotification.domain, body.domain),
                eq(sslCertificateNotification.validTo, body.validTo ?? ""),
            ),
            orderBy: (table, { desc }) => [desc(table.lastNotifiedAt)],
        });

    const shouldNotify =
        body.error ||
        !body.isValid ||
        shouldSendSslNotification(
            body.daysUntilExpiry,
            lastNotification ?? null,
            notificationThreshold,
        );

    if (shouldNotify) {
        const now = new Date();

        await db.transaction(async (tx) => {
            if (lastNotification) {
                await tx
                    .update(sslCertificateNotification)
                    .set({
                        lastNotifiedAt: now,
                        daysUntilExpiryAtNotification:
                            body.daysUntilExpiry.toString(),
                        updatedAt: now,
                    })
                    .where(
                        eq(sslCertificateNotification.id, lastNotification.id),
                    );
            } else {
                await tx.insert(sslCertificateNotification).values({
                    id: crypto.randomUUID(),
                    monitorId: monitorRecord.id,
                    domain: body.domain,
                    validTo: body.validTo ?? "",
                    lastNotifiedAt: now,
                    daysUntilExpiryAtNotification:
                        body.daysUntilExpiry.toString(),
                });
            }

            await publishAppEvent(
                "monitor.ssl.expiring",
                {
                    monitorId: monitorRecord.id,
                    organizationId: monitorRecord.organizationId,
                    monitorName: monitorRecord.name,
                    domain: body.domain,
                    issuer: body.issuer,
                    validFrom: body.validFrom,
                    validTo: body.validTo,
                    daysUntilExpiry: body.daysUntilExpiry,
                    isValid: body.isValid,
                    error: body.error,
                    threshold: notificationThreshold,
                },
                { tx },
            );
        });
    }

    return NextResponse.json({
        success: true,
        notified: shouldNotify,
        threshold: notificationThreshold,
        daysUntilExpiry: body.daysUntilExpiry,
        nextNotificationIn: shouldNotify
            ? body.daysUntilExpiry > 7
                ? 7
                : 1
            : undefined,
    });
}

export const POST = withEvlog(handlePost);
