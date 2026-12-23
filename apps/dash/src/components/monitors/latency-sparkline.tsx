/** The latest response times as a bare line. */
export function LatencySparkline({ data }: { data: number[] }) {
    if (data.length < 2) return null;

    const max = Math.max(...data, 1);
    const points = data
        .map(
            (value, index) =>
                `${(index / (data.length - 1)) * 100},${23 - (value / max) * 20}`,
        )
        .join(" ");

    return (
        <svg
            aria-hidden="true"
            className="h-6 w-full text-muted-foreground"
            preserveAspectRatio="none"
            viewBox="0 0 100 24"
        >
            <polyline
                points={points}
                fill="none"
                stroke="currentColor"
                strokeLinejoin="round"
                strokeWidth="1.5"
                vectorEffect="non-scaling-stroke"
            />
        </svg>
    );
}
