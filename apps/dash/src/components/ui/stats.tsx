import type { ReactNode } from "react";
import { Frame, FramePanel } from "@/components/ui/frame";
import { cn } from "@/lib/utils";

export interface Stat {
    label: string;
    value: ReactNode;
    note?: ReactNode;
}

/** A few key facts side by side; two per row on phones. */
export function Stats({ stats }: { stats: Stat[] }) {
    return (
        <Frame>
            <dl
                className={cn(
                    "grid grid-cols-2 gap-1",
                    stats.length === 3
                        ? "max-md:*:last:col-span-2 md:grid-cols-3"
                        : "lg:grid-cols-4",
                )}
            >
                {stats.map((stat) => (
                    <FramePanel key={stat.label} className="min-w-0 p-4">
                        <dt className="text-muted-foreground text-xs">
                            {stat.label}
                        </dt>
                        <dd className="mt-1.5 break-words font-semibold text-base leading-snug">
                            {stat.value}
                        </dd>
                        {stat.note && (
                            <dd className="mt-1 text-muted-foreground text-xs">
                                {stat.note}
                            </dd>
                        )}
                    </FramePanel>
                ))}
            </dl>
        </Frame>
    );
}
