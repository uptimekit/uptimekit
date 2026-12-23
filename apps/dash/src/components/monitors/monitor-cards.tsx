import { formatDistanceToNow } from "date-fns";
import { getMonitorStatusLook } from "@/components/status";
import { Stats } from "@/components/ui/stats";

export function MonitorCards({
    monitor,
    currentStatusDuration,
    incidentCount,
}: {
    monitor: {
        status: string;
        active: boolean;
        type: string;
        lastCheck: string | Date | null;
    };
    currentStatusDuration: string;
    incidentCount: number;
}) {
    const { label } = getMonitorStatusLook(monitor);
    const lastCheck = monitor.lastCheck && new Date(monitor.lastCheck);

    return (
        <Stats
            stats={[
                {
                    label: `${label} for`,
                    value:
                        monitor.active && monitor.status !== "pending"
                            ? currentStatusDuration
                            : "–",
                },
                {
                    label: "Last check",
                    value: lastCheck
                        ? formatDistanceToNow(lastCheck, { addSuffix: true })
                        : "Never",
                    note: lastCheck && lastCheck.toLocaleTimeString(),
                },
                { label: "Incidents, last 24 hours", value: incidentCount },
            ]}
        />
    );
}
