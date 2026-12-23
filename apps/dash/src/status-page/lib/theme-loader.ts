import {
    normalizeStatusPageThemeId,
    type StatusPageThemeId,
} from "@uptimekit/config/status-page-themes";
import type { ComponentType } from "react";
import type {
    ThemeIncidentDetailProps,
    ThemePageProps,
    ThemeUpdatesProps,
} from "@/status-page/themes/types";

interface ThemeRuntime {
    page: () => Promise<{ default: ComponentType<ThemePageProps> }>;
    incident: () => Promise<{
        default: ComponentType<ThemeIncidentDetailProps>;
    }>;
    updates: () => Promise<{ default: ComponentType<ThemeUpdatesProps> }>;
}

const themeRuntimes: Record<StatusPageThemeId, ThemeRuntime> = {
    beacon: {
        page: () => import("@/status-page/themes/beacon/theme-page"),
        incident: () => import("@/status-page/themes/beacon/incident-detail"),
        updates: () => import("@/status-page/themes/beacon/updates"),
    },
    default: {
        page: () => import("@/status-page/themes/legacy/default/theme-page"),
        incident: () =>
            import("@/status-page/themes/legacy/default/incident-detail"),
        updates: () => import("@/status-page/themes/legacy/default/updates"),
    },
    flat: {
        page: () => import("@/status-page/themes/legacy/flat/theme-page"),
        incident: () =>
            import("@/status-page/themes/legacy/flat/incident-detail"),
        updates: () => import("@/status-page/themes/legacy/flat/updates"),
    },
    signal: {
        page: () => import("@/status-page/themes/legacy/signal/theme-page"),
        incident: () =>
            import("@/status-page/themes/legacy/signal/incident-detail"),
        updates: () => import("@/status-page/themes/legacy/signal/updates"),
    },
    spark: {
        page: () => import("@/status-page/themes/legacy/spark/theme-page"),
        incident: () =>
            import("@/status-page/themes/legacy/spark/incident-detail"),
        updates: () => import("@/status-page/themes/legacy/spark/updates"),
    },
    dashboard: {
        page: () => import("@/status-page/themes/legacy/dashboard/theme-page"),
        incident: () =>
            import("@/status-page/themes/legacy/dashboard/incident-detail"),
        updates: () => import("@/status-page/themes/legacy/dashboard/updates"),
    },
    uppies: {
        page: () => import("@/status-page/themes/legacy/uppies/theme-page"),
        incident: () =>
            import("@/status-page/themes/legacy/uppies/incident-detail"),
        updates: () => import("@/status-page/themes/legacy/uppies/updates"),
    },
};

export async function loadThemeComponent(
    themeId: string,
): Promise<ComponentType<ThemePageProps>> {
    const module =
        await themeRuntimes[normalizeStatusPageThemeId(themeId)].page();
    return module.default;
}

export async function loadIncidentDetailComponent(
    themeId: string,
): Promise<ComponentType<ThemeIncidentDetailProps>> {
    const module =
        await themeRuntimes[normalizeStatusPageThemeId(themeId)].incident();
    return module.default;
}

export async function loadUpdatesComponent(
    themeId: string,
): Promise<ComponentType<ThemeUpdatesProps>> {
    const module =
        await themeRuntimes[normalizeStatusPageThemeId(themeId)].updates();
    return module.default;
}
