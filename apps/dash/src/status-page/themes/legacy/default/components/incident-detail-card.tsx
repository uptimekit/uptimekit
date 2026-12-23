import { IncidentCard } from "@/status-page/components/incident-card";
import { isIncidentOver } from "@/status-page/lib/status-event";
import type { Incident } from "@/status-page/themes/types";

interface IncidentDetailCardProps {
    incident: Incident;
}

export function IncidentDetailCard({ incident }: IncidentDetailCardProps) {
    const isResolved = isIncidentOver(incident);

    return (
        <div className={isResolved ? "opacity-80" : undefined}>
            <div className="mb-2 font-medium text-muted-foreground text-sm tracking-wider">
                {isResolved ? "Previous Incident Report" : "Incident Report"}
            </div>
            <IncidentCard
                incident={incident}
                mode="expanded"
                className="border-border bg-card shadow-sm"
            />
        </div>
    );
}
