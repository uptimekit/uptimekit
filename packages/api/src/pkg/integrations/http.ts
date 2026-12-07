import type { OutgoingHttpHeaders } from "node:http";
import { fetchPublicHttpUrl } from "../../lib/safe-url";

const DEFAULT_TIMEOUT_MS = 10_000;

interface WebhookRequest {
    method?: string;
    headers?: OutgoingHttpHeaders;
    body?: string;
    // Redirects are never followed; accepted so callers can state it.
    redirect?: "error";
}

/**
 * Sends through the SSRF-pinned client: each connection re-checks the IP it
 * resolves, so DNS rebinding cannot reach an internal host, and redirects are
 * never followed.
 */
export async function fetchIntegrationWebhook(
    url: string,
    init: WebhookRequest,
    timeoutMs = DEFAULT_TIMEOUT_MS,
) {
    const response = await fetchPublicHttpUrl(url, {
        label: "Webhook",
        method: init.method,
        headers: init.headers,
        body: init.body,
        timeoutMs,
    });

    if (!response.ok) {
        throw new Error(
            `Webhook request failed with ${response.status}${response.body ? `: ${response.body}` : ""}`,
        );
    }

    return response;
}
