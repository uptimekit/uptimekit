import { IncidentCard } from "@/status-page/components/incident-card";
import {
    getIncidentHistoryLabel,
    type IncidentHistoryPeriod,
} from "@/status-page/lib/incident-history";
import type { Incident } from "@/status-page/themes/types";

interface UpdatesListProps {
    incidentsByDate: Record<string, Incident[]>;
    selectedPeriod: IncidentHistoryPeriod;
}

export function UpdatesList({
    incidentsByDate,
    selectedPeriod,
}: UpdatesListProps) {
    const emptyMessage =
        selectedPeriod === "all"
            ? "No history items to display."
            : `No history items in the last ${getIncidentHistoryLabel(selectedPeriod)}.`;

    return (
        <div className="space-y-12">
            {Object.keys(incidentsByDate).length === 0 ? (
                <p className="text-center text-muted-foreground">
                    {emptyMessage}
                </p>
            ) : (
                Object.entries(incidentsByDate).map(([date, incidents]) => (
                    <div key={date}>
                        <div className="mb-6 border-border border-b pb-2 font-semibold text-foreground text-xl">
                            {date}
                        </div>
                        <div className="space-y-4">
                            {incidents.map((incident) => (
                                <IncidentCard
                                    key={incident.id}
                                    incident={incident}
                                    mode="link"
                                    href={incident.detailsLink}
                                    className="border-border bg-card shadow-sm"
                                />
                            ))}
                        </div>
                    </div>
                ))
            )}
        </div>
    );
}
