/**
 * Decide whether to warn about a certificate: once when it enters the
 * threshold, then every 7 days, and daily for the last 7 days.
 *
 * @param lastNotification - The last warning about this same certificate. A
 * renewed one, or one served in another region, has its own.
 */
export function shouldSendSslNotification(
    daysUntilExpiry: number,
    lastNotification: { daysUntilExpiryAtNotification: string } | null,
    threshold: number,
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
    const daysSinceLastNotification = lastDays - daysUntilExpiry;
    return daysSinceLastNotification >= (daysUntilExpiry <= 7 ? 1 : 7);
}
