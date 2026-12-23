import { describe, expect, it } from "vitest";
import { shouldSendSslNotification } from "./ssl-notification";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Report daily until `renewAt` days are left, renew for 90 days, repeat. */
function simulate(renewAt: number, cycles: number) {
    const notified: number[][] = [];
    let last: Parameters<typeof shouldSendSslNotification>[1] = null;
    let now = Date.parse("2026-01-01T00:00:00Z");

    for (let cycle = 0; cycle < cycles; cycle++) {
        const days: number[] = [];
        for (let left = 90; left >= renewAt; left--) {
            if (shouldSendSslNotification(left, last, 30, new Date(now))) {
                days.push(left);
                last = {
                    lastNotifiedAt: new Date(now),
                    daysUntilExpiryAtNotification: String(left),
                };
            }
            now += DAY_MS;
        }
        notified.push(days);
    }

    return notified;
}

describe("shouldSendSslNotification", () => {
    it.each([2, 9, 30])(
        "warns on the same days after a renewal at %i days left",
        (renewAt) => {
            const [first, second] = simulate(renewAt, 2);

            expect(first?.[0]).toBe(30);
            expect(second).toEqual(first);
        },
    );

    it("warns weekly, then daily in the last week", () => {
        expect(simulate(0, 1)[0]).toEqual([
            30, 23, 16, 9, 7, 6, 5, 4, 3, 2, 1, 0,
        ]);
    });
});
