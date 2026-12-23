import { buildPath } from "@/status-page/lib/route-utils";
import type { ThemeIncidentDetailProps } from "@/status-page/themes/types";
import { BackLink } from "./components/back-link";
import { CurrentIssuesBanner } from "./components/current-issues-banner";
import { DetailCard } from "./components/detail-card";
import { Footer } from "./components/footer";
import { Header } from "./components/header";
import "./style.css";

export default function SignalIncidentDetail({
    data,
}: ThemeIncidentDetailProps) {
    const { config, incident, activeIssues } = data;
    const otherActiveIssues = activeIssues.filter(
        (issue) => issue.id !== incident.id,
    );
    const { design } = config;

    return (
        <div className="signal-theme flex min-h-screen flex-col bg-background font-sans text-foreground">
            <Header
                title={config.name}
                logoUrl={design.logoUrl}
                contactUrl={design.contactUrl}
                websiteUrl={design.websiteUrl}
                statusPageId={config.id}
                slug={config.routeSlug}
                allowSubscriptions={design.allowSubscriptions}
            />

            <main className="w-full flex-1">
                <div className="mx-auto flex w-full max-w-[822px] flex-col gap-8 px-4 pt-12 pb-[60px]">
                    <BackLink href={buildPath("/", config.routeSlug)} />
                    <CurrentIssuesBanner activeIssues={otherActiveIssues} />
                    <DetailCard
                        incident={incident}
                        eyebrow="Incident report"
                        description={incident.description}
                    />
                </div>
            </main>

            <Footer />
        </div>
    );
}
