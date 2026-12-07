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
 * For the operator-configured Apprise sidecar, which is internal by design, so
 * it skips the public-address checks. Never pass a user-supplied URL here.
 */
export async function fetchInternalWebhook(
    url: string,
    init: WebhookRequest,
    timeoutMs = DEFAULT_TIMEOUT_MS,
) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetch(url, {
            method: init.method,
            headers: init.headers as Record<string, string> | undefined,
            body: init.body,
            redirect: "error",
            signal: controller.signal,
        });

        if (!response.ok) {
            const body = await response.text().catch(() => "");
            throw new Error(
                `Webhook request failed with ${response.status}${body ? `: ${body}` : ""}`,
            );
        }

        return response;
    } catch (error) {
        if (error instanceof Error && error.name === "AbortError") {
            throw new Error(`Webhook request timed out after ${timeoutMs}ms`);
        }

        throw error;
    } finally {
        clearTimeout(timeoutId);
    }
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
