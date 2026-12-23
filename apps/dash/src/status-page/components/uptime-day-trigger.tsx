"use client";

import { Popover } from "@base-ui/react/popover";
import {
    type KeyboardEvent,
    type PointerEvent,
    type ReactNode,
    useEffect,
    useRef,
    useState,
} from "react";
import { formatTooltipDate } from "@/status-page/lib/uptime";
import { cn } from "@/status-page/lib/utils";
import type { UptimeDay } from "@/status-page/themes/types";
import { getDaySummary, UptimeDayPanel } from "./uptime-day-panel";

// Long enough to cross from the bar into the panel without it closing.
const CLOSE_DELAY_MS = 120;

const PANEL_BORDER_PX = 1;

// The card the panel stretches across, so it opens edge to edge.
const SURFACE_SELECTOR = "[data-uptime-surface]";

/**
 * Wraps one monitor's row of day bars. Hovering, tapping or arrowing to a day
 * opens its panel below the row.
 */
export function UptimeDayTrigger({
    label,
    days,
    className,
    children,
}: {
    label: string;
    days: UptimeDay[];
    className?: string;
    children: (activeIndex: number | null) => ReactNode;
}) {
    const triggerRef = useRef<HTMLDivElement>(null);
    const popupRef = useRef<HTMLDivElement>(null);
    const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const [activeIndex, setActiveIndex] = useState<number | null>(null);
    const [insets, setInsets] = useState({ left: 0, right: 0 });
    const activeDay = activeIndex === null ? undefined : days[activeIndex];
    const announcedDay = activeDay ?? days.at(-1);

    useEffect(() => () => clearTimeout(closeTimer.current), []);

    const getSurface = () =>
        triggerRef.current?.closest(SURFACE_SELECTOR) ?? triggerRef.current;

    const keepOpen = () => clearTimeout(closeTimer.current);

    const close = () => {
        keepOpen();
        setActiveIndex(null);
    };

    const open = (index: number) => {
        keepOpen();
        const nextIndex = Math.max(0, Math.min(days.length - 1, index));
        if (nextIndex === activeIndex) return;

        const bar = triggerRef.current?.getBoundingClientRect();
        const surface = getSurface()?.getBoundingClientRect();
        if (bar && surface) {
            setInsets({
                left: bar.left - surface.left - PANEL_BORDER_PX,
                right: surface.right - bar.right - PANEL_BORDER_PX,
            });
        }
        setActiveIndex(nextIndex);
    };

    const openAtPointer = (event: PointerEvent<HTMLDivElement>) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const ratio = (event.clientX - rect.left) / rect.width;
        open(Math.floor(ratio * days.length));
    };

    const closeSoon = (event: PointerEvent<HTMLDivElement>) => {
        // A lifted finger also "leaves"; taps close by pressing elsewhere.
        if (event.pointerType !== "mouse") return;
        keepOpen();
        closeTimer.current = setTimeout(() => {
            if (popupRef.current?.contains(document.activeElement)) return;
            setActiveIndex(null);
        }, CLOSE_DELAY_MS);
    };

    const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const lastIndex = days.length - 1;
        const targets: Record<string, number> = {
            ArrowLeft: activeIndex === null ? lastIndex : activeIndex - 1,
            ArrowRight: activeIndex === null ? lastIndex : activeIndex + 1,
            Home: 0,
            End: lastIndex,
        };

        if (event.key in targets) {
            event.preventDefault();
            open(targets[event.key]);
        } else if (event.key === "Tab") {
            close();
        } else if (event.key === "Enter") {
            event.preventDefault();
            if (activeIndex === null) open(lastIndex);
            else popupRef.current?.querySelector("a")?.focus();
        }
    };

    // The panel is portaled to the end of the page, so leaving it by keyboard has
    // to continue from the bar instead.
    const handlePanelKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key !== "Tab") return;
        const links = popupRef.current?.querySelectorAll("a") ?? [];
        const edgeLink = event.shiftKey ? links[0] : links[links.length - 1];
        if (edgeLink && document.activeElement !== edgeLink) return;

        if (event.shiftKey) event.preventDefault();
        triggerRef.current?.focus();
        if (!event.shiftKey) close();
    };

    if (!announcedDay) return null;

    return (
        <Popover.Root
            open={activeDay !== undefined}
            onOpenChange={(isOpen, details) => {
                const target = details.event.target;
                const isOwnBar =
                    target instanceof Node &&
                    triggerRef.current?.contains(target);
                if (isOpen || (details.reason === "outside-press" && isOwnBar))
                    return;
                close();
                if (details.reason === "escape-key")
                    triggerRef.current?.focus();
            }}
        >
            <div
                ref={triggerRef}
                role="slider"
                tabIndex={0}
                data-uptime-open={activeDay ? "" : undefined}
                aria-label={`${label} daily uptime`}
                aria-valuemin={1}
                aria-valuemax={days.length}
                aria-valuenow={(activeIndex ?? days.length - 1) + 1}
                aria-valuetext={`${formatTooltipDate(announcedDay.date)}: ${getDaySummary(announcedDay)}`}
                className={cn(
                    "cursor-pointer touch-pan-y rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                    className,
                )}
                onPointerDown={openAtPointer}
                onPointerMove={openAtPointer}
                onPointerLeave={closeSoon}
                onKeyDown={handleKeyDown}
                onBlur={(event) => {
                    if (!popupRef.current?.contains(event.relatedTarget)) {
                        close();
                    }
                }}
            >
                {children(activeIndex)}
            </div>
            <Popover.Portal>
                <Popover.Positioner
                    anchor={() => {
                        const bar = triggerRef.current;
                        const surface = getSurface();
                        if (!bar || !surface) return null;
                        return {
                            contextElement: bar,
                            getBoundingClientRect: () => {
                                const row = bar.getBoundingClientRect();
                                const card = surface.getBoundingClientRect();
                                return new DOMRect(
                                    card.left,
                                    row.top,
                                    card.width,
                                    row.height,
                                );
                            },
                        };
                    }}
                    side="bottom"
                    // Clears the days that grow around the pointer.
                    sideOffset={6}
                    collisionPadding={0}
                    className="z-50 w-(--anchor-width)"
                >
                    <Popover.Popup
                        ref={popupRef}
                        initialFocus={false}
                        finalFocus={false}
                        aria-label={`${label} day details`}
                        // Same surface as the card, open towards the bar, so the row itself seems to open up.
                        className="fade-in-0 animate-in rounded-b-xl border border-border border-t-0 bg-card pt-1 pb-2.5 text-card-foreground shadow-xl outline-none duration-150 data-[side=top]:rounded-t-xl data-[side=top]:rounded-b-none data-[side=top]:border-t data-[side=top]:border-b-0 data-[side=top]:pt-3.5 motion-reduce:animate-none"
                        style={{
                            paddingLeft: insets.left,
                            paddingRight: insets.right,
                        }}
                        onKeyDown={handlePanelKeyDown}
                        onPointerEnter={keepOpen}
                        onPointerLeave={closeSoon}
                    >
                        {activeDay ? (
                            <UptimeDayPanel
                                key={activeDay.date}
                                day={activeDay}
                            />
                        ) : null}
                    </Popover.Popup>
                </Popover.Positioner>
            </Popover.Portal>
        </Popover.Root>
    );
}
