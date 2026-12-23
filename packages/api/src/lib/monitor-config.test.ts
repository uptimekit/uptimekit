import { describe, expect, it } from "vitest";
import {
    monitorConfigSchema,
    toWorkerHeaders,
    toWorkerMonitorConfig,
} from "./monitor-config";

describe("monitorConfigSchema", () => {
    it("turns numeric text into a number and keeps unknown fields", () => {
        expect(
            monitorConfigSchema.parse({ port: "443", componentId: "abc" }),
        ).toEqual({ port: 443, componentId: "abc" });
    });

    it.each([
        { port: "https" },
        { port: 443.5 },
        { port: 70_000 },
        { url: 5 },
        { checkSsl: "yes" },
    ])("rejects %j", (config) => {
        expect(monitorConfigSchema.safeParse(config).success).toBe(false);
    });
});

describe("toWorkerMonitorConfig", () => {
    it("only returns types the worker can decode", () => {
        const broken = Object.fromEntries(
            Object.keys(monitorConfigSchema.shape).map((key) => [
                key,
                { nested: true },
            ]),
        );

        for (const config of [null, "text", {}, broken]) {
            const result = toWorkerMonitorConfig(config);
            expect(Number.isInteger(result.port)).toBe(true);
            expect(result).toMatchObject({
                method: "GET",
                checkSsl: true,
                sslCertExpiryNotificationDays: 30,
                headers: {},
            });
            expect(typeof result.url).toBe("string");
            expect(typeof result.keyword).toBe("string");
        }
    });

    it("repairs values saved before validation", () => {
        expect(
            toWorkerMonitorConfig({ port: "443", keyword: 5, checkSsl: false }),
        ).toMatchObject({ port: 443, keyword: "5", checkSsl: false });
    });
});

describe("toWorkerHeaders", () => {
    it("converts dashboard header rows into a worker header map, dropping empty rows", () => {
        expect(
            toWorkerHeaders([
                { key: "Authorization", value: "Bearer token" },
                { key: "", value: "" },
                { key: "X-Api-Key", value: "abc" },
            ]),
        ).toEqual({
            Authorization: "Bearer token",
            "X-Api-Key": "abc",
        });
    });

    it("skips null and malformed rows instead of throwing", () => {
        expect(
            toWorkerHeaders([
                null,
                { key: "Authorization", value: "Bearer token" },
                { key: "X-Num", value: 42 },
            ] as unknown as Array<{ key: string; value: string }>),
        ).toEqual({ Authorization: "Bearer token" });
    });

    it("passes through object maps and defaults missing headers to an empty map", () => {
        expect(toWorkerHeaders({ Authorization: "Bearer token" })).toEqual({
            Authorization: "Bearer token",
        });
        expect(toWorkerHeaders(undefined)).toEqual({});
    });
});
