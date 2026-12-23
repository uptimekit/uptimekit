"use client";

import { useSyncExternalStore } from "react";
import { formatEventDateTime } from "@/status-page/lib/status-event";

const formats = {
    dateTime: {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    },
    time: { hour: "2-digit", minute: "2-digit" },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

const noUpdates = () => () => {};

/** A time in the visitor's own zone. The server doesn't know it, so it sends UTC. */
export function LocalTime({
    value,
    format = "dateTime",
}: {
    value: Date | string;
    format?: keyof typeof formats;
}) {
    const date = new Date(value);
    const utc = `${formatEventDateTime(date)} UTC`;
    const label = useSyncExternalStore(
        noUpdates,
        () =>
            date.toLocaleString(undefined, {
                ...formats[format],
                year:
                    format === "time" ||
                    date.getFullYear() === new Date().getFullYear()
                        ? undefined
                        : "numeric",
            }),
        () => utc,
    );

    return (
        <time dateTime={date.toISOString()} title={utc}>
            {label}
        </time>
    );
}
