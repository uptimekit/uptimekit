const DAY_MS = 24 * 60 * 60 * 1000;
// Regions can serve slightly different certificates; a renewal adds far more.
const RENEWAL_MIN_EXTENSION_MS = 7 * DAY_MS;

interface LastSslNotification {
    lastNotifiedAt: Date;
    daysUntilExpiryAtNotification: string;
}

/**
 * Decide whether to warn about a certificate: once when it enters the
 * threshold, then every 7 days, and daily for the last 7 days.
 */
export function shouldSendSslNotification(
    daysUntilExpiry: number,
    lastNotification: LastSslNotification | null,
    threshold: number,
    now = new Date(),
): boolean {
    if (daysUntilExpiry < 0) {
        return true;
    }

    if (daysUntilExpiry > threshold) {
        return false;
    }

    if (!lastNotification) {
        return true;
    }

    const lastDays = Number.parseFloat(
        lastNotification.daysUntilExpiryAtNotification,
    );
    const lastExpiryMs =
        lastNotification.lastNotifiedAt.getTime() + lastDays * DAY_MS;
    const expiryMs = now.getTime() + daysUntilExpiry * DAY_MS;
    if (expiryMs - lastExpiryMs > RENEWAL_MIN_EXTENSION_MS) {
        return true;
    }

    const daysSinceLastNotification = lastDays - daysUntilExpiry;
    return daysSinceLastNotification >= (daysUntilExpiry <= 7 ? 1 : 7);
}
