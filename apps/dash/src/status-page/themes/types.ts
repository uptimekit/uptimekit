import type { TimeRange } from "@uptimekit/api/lib/time-ranges";
import type {
    BeaconLook,
    StatusPageBarStyle,
    StatusPageThemeId,
    UppiesLook,
} from "@uptimekit/config/status-page-themes";
import type { IncidentHistoryPeriod } from "@/status-page/lib/incident-history";

export type StatusPageColorMode = "light" | "dark" | "system";

// Status Type Definition
export type StatusType =
    | "operational"
    | "degraded"
    | "partial_outage"
    | "major_outage"
    | "maintenance"
    | "maintenance_scheduled"
    | "maintenance_completed"
    | "unknown";

export interface UptimeDayEvent {
    id: string;
    title: string;
    status: StatusType;
    link: string;
    // Clipped to the day.
    startMs: number;
    endMs: number;
    ongoing: boolean;
    // The parts to draw: an incident leaves out its monitor's maintenance.
    impactRanges: TimeRange[];
}

// Uptime Day Definition
export interface UptimeDay {
    date: string;
    status: StatusType;
    uptime: number;
    downtimeMs?: number;
    maintenanceMs?: number;
    monitoredMs?: number;
    annotation?: string;
    duration?: string;
    incidentLink?: string;
    events?: UptimeDayEvent[];
    // Set on the current day, whose remaining hours have not happened yet.
    observedUntilMs?: number;
}

export interface StatusPageDesign {
    themeId?: StatusPageThemeId;
    theme?: StatusPageColorMode;
    logoUrl?: string;
    faviconUrl?: string;
    websiteUrl?: string;
    contactUrl?: string;
    customCss?: string;
    headerLayout?: "vertical" | "horizontal";
    barStyle?: StatusPageBarStyle;
    barDays?: 30 | 60 | 90;
    percentDigits?: number;
    defaultSectionCollapsible?: boolean;
    defaultSectionCollapsed?: boolean;
    allowSubscriptions?: boolean;
    beacon?: Partial<BeaconLook>;
    uppies?: Partial<UppiesLook>;
}

export interface NormalizedStatusPageDesign {
    themeId: StatusPageThemeId;
    theme: StatusPageColorMode;
    logoUrl?: string;
    faviconUrl?: string;
    websiteUrl?: string;
    contactUrl?: string;
    customCss: string;
    headerLayout: "vertical" | "horizontal";
    barStyle: StatusPageBarStyle;
    barDays: 30 | 60 | 90;
    percentDigits: number;
    defaultSectionCollapsible: boolean;
    defaultSectionCollapsed: boolean;
    allowSubscriptions: boolean;
    beacon: BeaconLook;
    uppies: UppiesLook;
}

export interface MonitorGroup {
    id: string;
    name: string;
    order: number;
    collapsible: boolean;
    defaultCollapsed: boolean;
}

export interface Monitor {
    id: string;
    name: string;
    currentStatus: StatusType;
    avgUptime: number;
    history: UptimeDay[];
    displayStyle: "history" | "status";
    description?: string | null;
    group?: MonitorGroup | null;
}

export interface GroupedMonitors {
    group: MonitorGroup | null;
    monitors: Monitor[];
}

export interface IncidentActivity {
    id: string;
    message: string;
    createdAt: Date;
    type: string;
}

export interface IncidentMonitor {
    monitor: {
        id: string;
        name: string;
    };
}

export interface Incident {
    id: string;
    title: string;
    description?: string | null;
    status: string;
    severity: string;
    startedAt: Date;
    endedAt: Date | null;
    monitors: IncidentMonitor[];
    activities: IncidentActivity[];
    detailsLink: string;
}

export interface MaintenanceMonitor {
    monitorId: string;
    monitor: {
        id: string;
        name: string;
    };
}

export interface Maintenance {
    id: string;
    title: string;
    description: string | null;
    status: string;
    startAt: Date;
    endAt: Date | null;
    createdAt: Date;
    monitors: MaintenanceMonitor[];
    detailsLink: string;
}

export interface StatusPageConfig {
    id: string;
    name: string;
    slug: string;
    routeSlug?: string;
    design: NormalizedStatusPageDesign;
}

export interface LinkedStatusPage {
    id: string;
    name: string;
    url: string;
    // null for password-protected pages so their status isn't leaked
    status: StatusType | null;
}

export interface StatusPageData {
    config: StatusPageConfig;
    overallStatus: StatusType;
    linkedPages?: LinkedStatusPage[];
    monitorGroups: GroupedMonitors[];
    activeIssues: Incident[];
    scheduledMaintenances: Maintenance[];
    pastIncidents: Record<string, Incident[]>;
    lastUpdated: string;
}

export interface ThemePageProps {
    data: StatusPageData;
}

export interface IncidentDetailData {
    config: StatusPageConfig;
    incident: Incident;
    activeIssues: Incident[];
}

export interface UpdatesPageData {
    config: StatusPageConfig;
    allUpdates: Incident[];
    incidentsByDate: Record<string, Incident[]>;
    activeIssues: Incident[];
    selectedPeriod: IncidentHistoryPeriod;
}

export interface ThemeIncidentDetailProps {
    data: IncidentDetailData;
}

export interface ThemeUpdatesProps {
    data: UpdatesPageData;
}
