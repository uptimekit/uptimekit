import { expect, it } from "vitest";
import { shouldSendSslNotification } from "./ssl-notification";

it("warns weekly, then daily in the last week", () => {
    const notified: number[] = [];
    let last: { daysUntilExpiryAtNotification: string } | null = null;

    for (let days = 90; days >= 0; days--) {
        if (shouldSendSslNotification(days, last, 30)) {
            notified.push(days);
            last = { daysUntilExpiryAtNotification: String(days) };
        }
    }

    expect(notified).toEqual([30, 23, 16, 9, 7, 6, 5, 4, 3, 2, 1, 0]);
});
