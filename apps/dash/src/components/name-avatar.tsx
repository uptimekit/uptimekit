import { bayer, noise } from "@/lib/dither";
import { cn } from "@/lib/utils";

const SIZE = 12;

/** Stands in for a missing picture: a dithered square, always the same for the same name. */
export function NameAvatar({
    name,
    className,
}: {
    name: string;
    className?: string;
}) {
    const seed = [...name].reduce(
        (sum, letter) => (sum * 31 + (letter.codePointAt(0) ?? 0)) % 9973,
        7,
    );
    const tones = ["", "", ""];
    for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
            const slope =
                (x - SIZE / 2) * Math.cos(seed) +
                (y - SIZE / 2) * Math.sin(seed);
            const level = 0.5 + 0.07 * slope + 0.5 * noise(x / 4 + seed, y / 4);
            const tone = Math.min(
                tones.length,
                Math.floor(level * tones.length + bayer[y % 4][x % 4] / 16),
            );
            if (tone > 0) tones[tone - 1] += `M${x} ${y}h1v1h-1z`;
        }
    }

    return (
        <svg
            aria-hidden="true"
            className={cn("size-full", className)}
            fill={`oklch(0.8 0.16 ${seed % 360})`}
            shapeRendering="crispEdges"
            style={{ background: `oklch(0.3 0.06 ${seed % 360})` }}
            viewBox={`0 0 ${SIZE} ${SIZE}`}
        >
            {tones.map((path, index) => (
                <path
                    // biome-ignore lint/suspicious/noArrayIndexKey: the tones never move
                    key={index}
                    d={path}
                    fillOpacity={(index + 1) / tones.length}
                />
            ))}
        </svg>
    );
}
