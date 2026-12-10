"use client";

import Link from "next/link";
import { type ComponentProps, type MouseEvent, useState } from "react";

/**
 * A `Link` that prefetches on hover instead of when it scrolls into view.
 *
 * Dashboard routes are dynamic, so a viewport prefetch fetches little beyond
 * the route tree and metadata, yet each one is a server request with a session
 * lookup. Lists repeated on every page (sidebar monitors and incidents) fired
 * dozens of them per navigation and crowded out the page's own data requests.
 */
export function HoverPrefetchLink<RouteType>({
    onMouseEnter,
    ...props
}: ComponentProps<typeof Link<RouteType>>) {
    const [isIntentShown, setIsIntentShown] = useState(false);

    const handleMouseEnter = (event: MouseEvent<HTMLAnchorElement>) => {
        setIsIntentShown(true);
        onMouseEnter?.(event);
    };

    return (
        <Link
            {...props}
            prefetch={isIntentShown ? null : false}
            onMouseEnter={handleMouseEnter}
        />
    );
}
