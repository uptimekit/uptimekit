import {
    type BeaconLook,
    beaconAccents,
} from "@uptimekit/config/status-page-themes";
import type { StatusType } from "@/status-page/themes/types";

export const statusLabels: Record<StatusType, string> = {
    operational: "Operational",
    degraded: "Degraded",
    partial_outage: "Partial outage",
    major_outage: "Outage",
    maintenance: "Maintenance",
    maintenance_scheduled: "Planned",
    maintenance_completed: "Completed",
    unknown: "No data",
};

const radii: Record<BeaconLook["corners"], string> = {
    sharp: "2px",
    soft: "10px",
    round: "16px",
};

const fonts: Record<BeaconLook["font"], string> = {
    allo: '"Allo"',
    system: "system-ui",
    rounded: 'ui-rounded, "SF Pro Rounded"',
    serif: '"Iowan Old Style", Georgia, serif',
    mono: 'ui-monospace, "SF Mono", Menlo, monospace',
};

/**
 * The look as CSS variables. They go on the document instead of the page's
 * wrapper, because dialogs and the day panel are rendered outside of it.
 */
export function getLookCss(look: BeaconLook): string {
    const accent = beaconAccents[look.accent];
    const colors =
        accent.hue === null
            ? "--beacon-hue:0;--beacon-tint:0;"
            : `--beacon-hue:${accent.hue};--beacon-accent:${accent.color};--beacon-accent-foreground:${accent.foreground};`;

    return `:where([data-theme="beacon"]){${colors}--beacon-radius:${radii[look.corners]};--beacon-font:${fonts[look.font]};}`;
}
