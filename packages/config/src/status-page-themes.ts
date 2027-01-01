import { z } from "zod";

export const statusPageThemeIds = [
    "beacon",
    "default",
    "flat",
    "signal",
    "spark",
    "dashboard",
    "uppies",
] as const;

export type StatusPageThemeId = (typeof statusPageThemeIds)[number];

export type StatusPageBarStyle = "normal" | "length" | "signal";

export interface StatusPageThemeCapabilities {
    headerLayout: boolean;
    barStyles: readonly StatusPageBarStyle[];
    groupCollapse: boolean;
    activeIssues: boolean;
    scheduledMaintenance: boolean;
    incidentHistory: boolean;
    websiteLink: boolean;
}

export interface StatusPageThemeDefinition {
    id: StatusPageThemeId;
    name: string;
    description: string;
    supportsDarkMode: boolean;
    // Kept for pages that already use it; new work goes into the current theme.
    legacy: boolean;
    capabilities: StatusPageThemeCapabilities;
}

const completeCapabilities = {
    headerLayout: true,
    barStyles: ["normal", "length", "signal"],
    groupCollapse: true,
    activeIssues: true,
    scheduledMaintenance: true,
    incidentHistory: true,
    websiteLink: true,
} as const satisfies StatusPageThemeCapabilities;

export const statusPageThemes = [
    {
        id: "beacon",
        name: "Beacon",
        description: "Says what is wrong first, in your colors",
        supportsDarkMode: true,
        legacy: false,
        capabilities: { ...completeCapabilities, headerLayout: false },
    },
    {
        id: "default",
        name: "Default",
        description: "Classic design with detailed uptime history",
        supportsDarkMode: true,
        legacy: true,
        capabilities: completeCapabilities,
    },
    {
        id: "flat",
        name: "Flat",
        description: "Simple, compact design without decorative shadows",
        supportsDarkMode: true,
        legacy: true,
        capabilities: completeCapabilities,
    },
    {
        id: "signal",
        name: "Signal",
        description: "Compact operational dashboard with hierarchical services",
        supportsDarkMode: true,
        legacy: true,
        capabilities: {
            ...completeCapabilities,
            headerLayout: false,
            barStyles: ["signal"],
        },
    },
    {
        id: "spark",
        name: "Spark",
        description: "Incident-focused dashboard with calendar history",
        supportsDarkMode: true,
        legacy: true,
        capabilities: {
            ...completeCapabilities,
            headerLayout: false,
            barStyles: ["normal"],
        },
    },
    {
        id: "dashboard",
        name: "Dashboard",
        description:
            "Console-style dashboard layout matching the UptimeKit console",
        supportsDarkMode: true,
        legacy: true,
        capabilities: completeCapabilities,
    },
    {
        id: "uppies",
        name: "Uppies",
        description:
            "Quiet, configurable page ported from uppies by ryana may que",
        supportsDarkMode: true,
        legacy: true,
        capabilities: {
            ...completeCapabilities,
            headerLayout: false,
            barStyles: ["normal"],
            groupCollapse: false,
        },
    },
] as const satisfies readonly StatusPageThemeDefinition[];

// Pages saved without a theme were made when this was the only one.
export const defaultStatusPageThemeId: StatusPageThemeId = "default";
export const newStatusPageThemeId: StatusPageThemeId = "beacon";

export function isStatusPageThemeId(
    value: unknown,
): value is StatusPageThemeId {
    return statusPageThemeIds.includes(value as StatusPageThemeId);
}

export function normalizeStatusPageThemeId(value: unknown): StatusPageThemeId {
    return isStatusPageThemeId(value) ? value : defaultStatusPageThemeId;
}

export function getStatusPageThemeDefinition(
    themeId: StatusPageThemeId,
): StatusPageThemeDefinition {
    const definition = statusPageThemes.find((theme) => theme.id === themeId);
    if (!definition) {
        throw new Error(`Unknown status page theme: ${themeId}`);
    }
    return definition;
}

// The look options copied from uppies (github.com/schmayterling/uppies).
export const uppiesAccentSwatches = [25, 55, 85, 150, 200, 245, 290, 330];
export const uppiesSurfaces = ["neutral", "paper"] as const;
export const uppiesCorners = ["sharp", "soft", "round"] as const;
export const uppiesFonts = ["system", "rounded", "serif", "mono"] as const;
export const uppiesAnnouncementColors = [
    "blue",
    "green",
    "amber",
    "red",
    "neutral",
    "accent",
] as const;

export interface UppiesLook {
    accentHue: number;
    surface: (typeof uppiesSurfaces)[number];
    corners: (typeof uppiesCorners)[number];
    font: (typeof uppiesFonts)[number];
    showStatusIcon: boolean;
    tagline: string;
    footerText: string;
    announcement: string;
    announcementColor: (typeof uppiesAnnouncementColors)[number];
    // One "label | https://url" per line, shown in the top bar.
    navLinks: string;
}

export const defaultUppiesLook: UppiesLook = {
    accentHue: 200,
    surface: "neutral",
    corners: "soft",
    font: "system",
    showStatusIcon: true,
    tagline: "",
    footerText: "",
    announcement: "",
    announcementColor: "blue",
    navLinks: "",
};

// Each accent is tuned by hand: one lightness for every hue looks washed out.
export const beaconAccents = {
    mono: { label: "Black and white", hue: null },
    violet: {
        label: "Violet",
        hue: 305,
        color: "oklch(0.52 0.19 305)",
        foreground: "oklch(0.99 0 0)",
    },
    lime: {
        label: "Lime",
        hue: 128,
        color: "oklch(0.86 0.2 128)",
        foreground: "oklch(0.2 0.04 128)",
    },
    teal: {
        label: "Teal",
        hue: 206.38,
        // The brightest teal sRGB can show. More chroma would differ between browsers.
        color: "oklch(0.905 0.154 194.8)",
        foreground: "oklch(0.2 0.03 180)",
    },
    sky: {
        label: "Sky",
        hue: 240,
        color: "oklch(0.68 0.14 240)",
        foreground: "oklch(0.2 0.04 240)",
    },
    pink: {
        label: "Pink",
        hue: 350,
        color: "oklch(0.7 0.18 350)",
        foreground: "oklch(0.2 0.04 350)",
    },
    orange: {
        label: "Orange",
        hue: 45,
        color: "oklch(0.68 0.19 45)",
        foreground: "oklch(0.2 0.04 45)",
    },
} as const;

export type BeaconAccent = keyof typeof beaconAccents;

export const beaconAccentNames = Object.keys(beaconAccents) as BeaconAccent[];

export const beaconBackdrops = ["dither", "plain"] as const;

export const beaconLookSchema = z.object({
    // mono keeps the page black and white, so only the status has a color.
    accent: z.enum(beaconAccentNames),
    backdrop: z.enum(beaconBackdrops),
    corners: z.enum(uppiesCorners),
    font: z.enum(["allo", ...uppiesFonts]),
    showUptime: z.boolean(),
    showPastIncidents: z.boolean(),
    tagline: z.string().max(200),
    footerText: z.string().max(500),
    announcement: z.string().max(1000),
    announcementColor: z.enum(uppiesAnnouncementColors),
    // One "label | https://url" per line, shown in the top bar.
    navLinks: z.string().max(2000),
});

export type BeaconLook = z.infer<typeof beaconLookSchema>;

export const defaultBeaconLook: BeaconLook = {
    accent: "mono",
    backdrop: "dither",
    corners: "soft",
    font: "allo",
    showUptime: true,
    showPastIncidents: true,
    tagline: "",
    footerText: "",
    announcement: "",
    announcementColor: "neutral",
    navLinks: "",
};

// 5.4.0 saved any hue from 0 to 360 instead of a named accent.
function getClosestAccent(savedHue: unknown): BeaconAccent {
    if (typeof savedHue !== "number") return "mono";

    let closest: BeaconAccent = "mono";
    let closestDistance = Number.POSITIVE_INFINITY;
    for (const name of beaconAccentNames) {
        const { hue } = beaconAccents[name];
        if (hue === null) continue;
        const apart = Math.abs(hue - savedHue) % 360;
        const distance = Math.min(apart, 360 - apart);
        if (distance < closestDistance) {
            closest = name;
            closestDistance = distance;
        }
    }
    return closest;
}

/** Keeps every valid choice and replaces the rest, so a bad value can't break a public page. */
export function normalizeBeaconLook(raw: unknown): BeaconLook {
    const saved: Record<string, unknown> =
        raw && typeof raw === "object" ? { ...raw } : {};
    const values = { accent: getClosestAccent(saved.accentHue), ...saved };
    const { data, error } = beaconLookSchema.safeParse({
        ...defaultBeaconLook,
        ...values,
    });
    if (data) return data;

    const invalid = new Set(error.issues.map((issue) => issue.path[0]));
    const valid = Object.entries(values).filter(([key]) => !invalid.has(key));
    return beaconLookSchema.parse({
        ...defaultBeaconLook,
        ...Object.fromEntries(valid),
    });
}
