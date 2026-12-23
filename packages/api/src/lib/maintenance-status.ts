export type MaintenanceStatus = "scheduled" | "in_progress" | "completed";

/** When something that is closed now ended: a window closed late still ended as planned. */
export function getClosingTime(
    item: { severity: string; plannedEndAt: Date | null },
    now: Date,
): Date {
    return item.severity === "maintenance" &&
        item.plannedEndAt &&
        item.plannedEndAt < now
        ? item.plannedEndAt
        : now;
}

export function getMaintenanceStatus(
    item: {
        startedAt: Date;
        plannedEndAt?: Date | null;
        endedAt: Date | null;
    },
    now = new Date(),
): MaintenanceStatus {
    if (item.endedAt) return "completed";
    if (item.plannedEndAt && item.plannedEndAt <= now) return "completed";
    if (item.startedAt > now) return "scheduled";
    return "in_progress";
}
