import { assertSafePublicHttpUrl } from "../../../lib/safe-url";

const HTTP_URL_PATTERN = /\bhttps?:\/\/[^\s,]+/gi;

/**
 * Apprise notification URLs support many schemes (slack://, discord://, etc.),
 * so only embedded HTTP(S) targets are checked for private-address access.
 */
export async function assertSafeAppriseNotifyUrl(rawUrl: string) {
    const httpUrls = rawUrl.match(HTTP_URL_PATTERN) ?? [];

    for (const httpUrl of httpUrls) {
        await assertSafePublicHttpUrl(httpUrl, {
            label: "apprise notify URL",
        });
    }
}
