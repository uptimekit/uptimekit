import type { BeaconLook } from "@uptimekit/config/status-page-themes";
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

const NEUTRAL_HUE = 128;

/**
 * The look as CSS variables. They go on the document instead of the page's
 * wrapper, because dialogs and the day panel are rendered outside of it.
 * Lightness and chroma stay fixed, so every hue keeps its contrast.
 */
export function getLookCss(look: BeaconLook): string {
    const hue = look.accentHue;
    const page = ':where([data-theme="beacon"])';
    const accent = (lightness: number) =>
        hue === null ? "" : `--beacon-accent:oklch(${lightness} 0.13 ${hue});`;

    return (
        `${page}{--beacon-hue:${hue ?? NEUTRAL_HUE};--beacon-radius:${radii[look.corners]};--beacon-font:${fonts[look.font]};${accent(0.48)}}` +
        `${page}:where(.dark){${accent(0.82)}}`
    );
}
