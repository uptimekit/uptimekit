import { IncidentHistoryPeriodSelector } from "@/status-page/components/incident-history-period-selector";
import { buildPath } from "@/status-page/lib/route-utils";
import type { ThemeUpdatesProps } from "@/status-page/themes/types";
import { BeaconShell, EventRow, EventTiming, Frame } from "./components";
import { sortByImpact } from "./summary";

export default function BeaconUpdates({ data }: ThemeUpdatesProps) {
    const { config, incidentsByDate, activeIssues, selectedPeriod } = data;
    // One list: the server groups by UTC day, but visitors see their own time zone.
    const incidents = Object.values(incidentsByDate).flat();

    return (
        <BeaconShell config={config} section="history">
            <h1 className="px-1 pt-2 font-semibold text-[28px] tracking-tight">
                Incident history
            </h1>
            <IncidentHistoryPeriodSelector
                basePath={buildPath("/updates", config.routeSlug)}
                selectedPeriod={selectedPeriod}
            />
            {activeIssues.length > 0 ? (
                <Frame title="Happening now">
                    <div className="beacon-panel divide-y divide-border">
                        {sortByImpact(activeIssues).map((incident) => (
                            <EventRow
                                key={incident.id}
                                incident={incident}
                                aside={<EventTiming incident={incident} />}
                            />
                        ))}
                    </div>
                </Frame>
            ) : null}
            {incidents.length > 0 ? (
                <Frame title="Past incidents">
                    <div className="beacon-panel divide-y divide-border">
                        {incidents.map((incident) => (
                            <EventRow
                                key={incident.id}
                                incident={incident}
                                aside={<EventTiming incident={incident} />}
                            />
                        ))}
                    </div>
                </Frame>
            ) : (
                <Frame>
                    <p className="beacon-panel px-4 py-8 text-center text-muted-foreground">
                        No incidents in this period.
                    </p>
                </Frame>
            )}
        </BeaconShell>
    );
}
