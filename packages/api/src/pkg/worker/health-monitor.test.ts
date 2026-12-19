import { describe, expect, it, vi } from "vitest";
import { checkOfflineWorkers } from "./health-monitor";

describe("worker health monitor", () => {
    const now = new Date("2026-05-23T12:00:00.000Z");

    it("notifies admins and marks workers notified when offline past threshold", async () => {
        const sendEmail = vi.fn().mockResolvedValue(undefined);
        const markWorkersNotified = vi.fn().mockResolvedValue(undefined);

        const notified = await checkOfflineWorkers({
            now,
            withExclusiveLock: async (fn) => {
                await fn();
                return true;
            },
            findUnnotifiedOfflineWorkers: async (threshold) => {
                expect(threshold.toISOString()).toBe(
                    "2026-05-23T11:45:00.000Z",
                );
                return [
                    {
                        id: "w-1",
                        name: "EU Worker",
                        location: "eu",
                        lastHeartbeat: new Date("2026-05-23T11:30:00.000Z"),
                    },
                ];
            },
            findAdminEmails: async () => ["admin@example.com"],
            findConfiguredChannel: async () => null,
            isEmailConfigured: () => true,
            sendEmail,
            markWorkersNotified,
        });

        expect(notified).toHaveLength(1);
        expect(sendEmail).toHaveBeenCalledTimes(1);
        expect(sendEmail.mock.calls[0]?.[0]).toMatchObject({
            to: "admin@example.com",
            subject: "[UptimeKit] Worker offline: EU Worker",
        });
        expect(markWorkersNotified).toHaveBeenCalledWith(
            [
                {
                    id: "w-1",
                    name: "EU Worker",
                    location: "eu",
                    lastHeartbeat: new Date("2026-05-23T11:30:00.000Z"),
                },
            ],
            now,
        );
    });

    it("leaves workers unmarked when email provider is not configured", async () => {
        const markWorkersNotified = vi.fn().mockResolvedValue(undefined);

        const notified = await checkOfflineWorkers({
            now,
            withExclusiveLock: async (fn) => {
                await fn();
                return true;
            },
            findUnnotifiedOfflineWorkers: async () => [
                {
                    id: "w-1",
                    name: "EU Worker",
                    location: "eu",
                    lastHeartbeat: new Date("2026-05-23T11:30:00.000Z"),
                },
            ],
            isEmailConfigured: () => false,
            findConfiguredChannel: async () => null,
            markWorkersNotified,
        });

        expect(notified).toEqual([]);
        expect(markWorkersNotified).not.toHaveBeenCalled();
    });

    it("times out stalled email deliveries so the lock is released", async () => {
        const markWorkersNotified = vi.fn().mockResolvedValue(undefined);

        const notified = await checkOfflineWorkers({
            now,
            emailTimeoutMs: 20,
            withExclusiveLock: async (fn) => {
                await fn();
                return true;
            },
            findUnnotifiedOfflineWorkers: async () => [
                {
                    id: "w-1",
                    name: "EU Worker",
                    location: "eu",
                    lastHeartbeat: new Date("2026-05-23T11:30:00.000Z"),
                },
            ],
            findAdminEmails: async () => ["admin@example.com"],
            findConfiguredChannel: async () => null,
            isEmailConfigured: () => true,
            sendEmail: () => new Promise(() => {}),
            markWorkersNotified,
        });

        expect(notified).toEqual([]);
        expect(markWorkersNotified).not.toHaveBeenCalled();
    });

    it("does not mark workers notified if all email deliveries fail", async () => {
        const sendEmail = vi.fn().mockRejectedValue(new Error("SMTP down"));
        const markWorkersNotified = vi.fn().mockResolvedValue(undefined);

        const notified = await checkOfflineWorkers({
            now,
            withExclusiveLock: async (fn) => {
                await fn();
                return true;
            },
            findUnnotifiedOfflineWorkers: async () => [
                {
                    id: "w-1",
                    name: "EU Worker",
                    location: "eu",
                    lastHeartbeat: new Date("2026-05-23T11:30:00.000Z"),
                },
            ],
            findAdminEmails: async () => ["admin@example.com"],
            findConfiguredChannel: async () => null,
            isEmailConfigured: () => true,
            sendEmail,
            markWorkersNotified,
        });

        expect(notified).toEqual([]);
        expect(markWorkersNotified).not.toHaveBeenCalled();
    });

    it("returns empty when advisory lock is held by another replica", async () => {
        const findUnnotifiedOfflineWorkers = vi.fn();

        const notified = await checkOfflineWorkers({
            now,
            withExclusiveLock: async () => false,
            findUnnotifiedOfflineWorkers,
        });

        expect(notified).toEqual([]);
        expect(findUnnotifiedOfflineWorkers).not.toHaveBeenCalled();
    });

    it("delivers alert to configured notification channel even when email is disabled", async () => {
        const markWorkersNotified = vi.fn().mockResolvedValue(undefined);
        const sendChannelAlert = vi.fn().mockResolvedValue(undefined);

        const notified = await checkOfflineWorkers({
            now,
            withExclusiveLock: async (fn) => {
                await fn();
                return true;
            },
            findUnnotifiedOfflineWorkers: async () => [
                {
                    id: "w-1",
                    name: "EU Worker",
                    location: "eu",
                    lastHeartbeat: new Date("2026-05-23T11:30:00.000Z"),
                },
            ],
            isEmailConfigured: () => false,
            findConfiguredChannel: async () => ({
                id: "ch-1",
                name: "Ops Discord",
                type: "discord",
                config: { webhookUrl: "https://discord.com/api/webhooks/1/2" },
            }),
            sendChannelAlert,
            markWorkersNotified,
        });

        expect(notified).toHaveLength(1);
        expect(sendChannelAlert).toHaveBeenCalledTimes(1);
        expect(sendChannelAlert.mock.calls[0]?.[1]).toMatchObject({
            title: "[UptimeKit] Worker offline: EU Worker",
            detectedAt: now.toISOString(),
        });
        expect(markWorkersNotified).toHaveBeenCalledTimes(1);
    });

    it("bounds oversized worker lists in channel alerts", async () => {
        const markWorkersNotified = vi.fn().mockResolvedValue(undefined);
        const sendChannelAlert = vi.fn().mockResolvedValue(undefined);
        const manyWorkers = Array.from({ length: 20 }, (_, index) => ({
            id: `w-${index + 1}`,
            name: `Worker ${index + 1}`,
            location: "eu",
            lastHeartbeat: new Date("2026-05-23T11:30:00.000Z"),
        }));

        const notified = await checkOfflineWorkers({
            now,
            withExclusiveLock: async (fn) => {
                await fn();
                return true;
            },
            findUnnotifiedOfflineWorkers: async () => manyWorkers,
            isEmailConfigured: () => false,
            findConfiguredChannel: async () => ({
                id: "ch-1",
                name: "Ops Slack",
                type: "slack",
                config: {
                    webhookUrl: "https://hooks.slack.com/services/1/2/3",
                },
            }),
            sendChannelAlert,
            markWorkersNotified,
        });

        expect(notified).toHaveLength(20);
        const sentPayload = sendChannelAlert.mock.calls[0]?.[1];
        expect(sentPayload?.title).toBe("[UptimeKit] 20 workers offline");
        expect(sentPayload?.description).toContain(
            "...and 5 more offline workers",
        );
        expect(sentPayload?.description.length).toBeLessThanOrEqual(2400);
    });
});
