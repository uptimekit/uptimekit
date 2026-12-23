import { z } from "zod";

const emptyToUndefined = (value: unknown) =>
    value === null || value === "" ? undefined : value;

const text = z.string().nullish();
const portSchema = z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(0).max(65_535).optional(),
);

/**
 * The fields a worker reads. It decodes its whole monitor list at once, so a
 * field of another type would cut it off from every monitor.
 */
export const monitorConfigSchema = z.looseObject({
    url: text,
    hostname: text,
    port: portSchema,
    resolverServers: text,
    recordType: text,
    method: text,
    body: text,
    acceptedStatusCodes: text,
    keyword: text,
    jsonPath: text,
    expectedValue: text,
    checkSsl: z.boolean().nullish(),
    sslCertExpiryNotificationDays: z.preprocess(
        emptyToUndefined,
        z.coerce.number().int().min(1).optional(),
    ),
});

type StoredMonitorHeaders =
    | Record<string, string>
    | Array<{ key: string; value: string }>;

/** Dashboards store headers as [{key,value}] rows; workers expect a map. Invalid rows (null, non-string fields) are skipped — older configs were saved unvalidated, and one bad monitor must not break the whole heartbeat. */
export function toWorkerHeaders(
    headers: StoredMonitorHeaders | undefined,
): Record<string, string> {
    if (!Array.isArray(headers)) {
        return headers ?? {};
    }
    const result: Record<string, string> = {};
    for (const row of headers) {
        if (
            typeof row?.key !== "string" ||
            typeof row?.value !== "string" ||
            !row.key
        ) {
            continue;
        }
        result[row.key] = row.value;
    }
    return result;
}

function toText(value: unknown) {
    return typeof value === "string" || typeof value === "number"
        ? String(value)
        : "";
}

/** Turn a stored config, which may predate validation, into what workers expect. */
export function toWorkerMonitorConfig(config: unknown) {
    const stored = (
        config && typeof config === "object" ? config : {}
    ) as Record<string, unknown>;
    const notificationDays = Number(stored.sslCertExpiryNotificationDays);

    return {
        url: toText(stored.url),
        hostname: toText(stored.hostname),
        port: portSchema.safeParse(stored.port).data ?? 0,
        resolverServers: toText(stored.resolverServers),
        recordType: toText(stored.recordType),
        method: toText(stored.method) || "GET",
        headers: toWorkerHeaders(
            stored.headers as StoredMonitorHeaders | undefined,
        ),
        body: toText(stored.body),
        acceptedStatusCodes: toText(stored.acceptedStatusCodes),
        keyword: toText(stored.keyword),
        jsonPath: toText(stored.jsonPath),
        expectedValue: toText(stored.expectedValue),
        checkSsl: stored.checkSsl !== false,
        sslCertExpiryNotificationDays:
            Number.isInteger(notificationDays) && notificationDays > 0
                ? notificationDays
                : 30,
    };
}
