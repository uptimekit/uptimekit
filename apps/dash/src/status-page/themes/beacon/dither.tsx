"use client";

import { useEffect, useRef } from "react";

const SQUARE_PX = 8;
const FRAME_MS = 125;
const tones = [0, 0.1, 0.24, 0.5, 1];

// The 4×4 Bayer matrix: the order in which a block's squares step up a tone.
const bayer = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5],
];

const clamp = (value: number) => Math.min(1, Math.max(0, value));

function hash(x: number, y: number) {
    const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return value - Math.floor(value);
}

function noise(x: number, y: number) {
    const column = Math.floor(x);
    const row = Math.floor(y);
    const [u, v] = [x - column, y - row].map((t) => t * t * (3 - 2 * t));
    const top = hash(column, row) * (1 - u) + hash(column + 1, row) * u;
    const bottom =
        hash(column, row + 1) * (1 - u) + hash(column + 1, row + 1) * u;
    return top * (1 - v) + bottom * v - 0.5;
}

function paint(canvas: HTMLCanvasElement, strength: number, seconds: number) {
    const columns = Math.ceil(canvas.offsetWidth / SQUARE_PX);
    const rows = Math.ceil(canvas.offsetHeight / SQUARE_PX);
    const context = canvas.getContext("2d");
    if (!context || !columns || !rows) return;

    // Setting the size also clears the canvas.
    canvas.width = columns;
    canvas.height = rows;
    context.fillStyle = getComputedStyle(canvas).color;
    // On phones the field sits above the text and fades down, not left.
    const isBanner = columns > rows * 3;

    for (let y = 0; y < rows; y++) {
        for (let x = 0; x < columns; x++) {
            const along = isBanner ? 1 - y / rows : x / columns;
            const across = isBanner ? x / columns : 1 - y / rows;
            const ragged = isBanner ? noise(x / 5, 3) : noise(3, y / 4);
            const edge = along - 0.1 + 0.34 * ragged;
            const cloud = noise(x / 8 - seconds / 4, y / 7 + seconds / 8);
            const level =
                4 *
                clamp(
                    strength *
                        (clamp((edge - 0.08) / 0.92) ** 1.7 *
                            (0.62 + 0.5 * across) +
                            0.85 * cloud * clamp(edge * 1.9 - 0.25)),
                );
            const step = level % 1 > (bayer[y % 4][x % 4] + 0.5) / 16 ? 1 : 0;
            context.globalAlpha = tones[Math.floor(level) + step];
            context.fillRect(x, y, 1, 1);
        }
    }
}

/** Squares in the current text color: the stronger, the more of them. Drifts only while `live`. */
export function Dither({
    strength,
    live,
    className,
}: {
    strength: number;
    live: boolean;
    className?: string;
}) {
    const ref = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const canvas = ref.current;
        if (!canvas) return;

        const startedAt = performance.now();
        const draw = () =>
            paint(canvas, strength, (performance.now() - startedAt) / 1000);

        const resize = new ResizeObserver(draw);
        resize.observe(canvas);
        // Light and dark are a class on the document.
        const theme = new MutationObserver(draw);
        theme.observe(document.documentElement, {
            attributeFilter: ["class"],
        });

        const reducedMotion = window.matchMedia(
            "(prefers-reduced-motion: reduce)",
        ).matches;
        const timer =
            live && !reducedMotion
                ? setInterval(() => {
                      if (!document.hidden) draw();
                  }, FRAME_MS)
                : undefined;

        return () => {
            resize.disconnect();
            theme.disconnect();
            clearInterval(timer);
        };
    }, [strength, live]);

    return (
        // biome-ignore lint/a11y/noAriaHiddenOnFocusable: a canvas without a tabindex can't be focused
        <canvas
            ref={ref}
            aria-hidden="true"
            className={className}
            style={{ imageRendering: "pixelated" }}
        />
    );
}
