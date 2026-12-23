"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const REFRESH_MS = 60_000;

/** Loads new data every minute, but only for a tab someone can see. */
export function AutoRefresh() {
    const router = useRouter();

    useEffect(() => {
        const timer = setInterval(() => {
            if (!document.hidden) router.refresh();
        }, REFRESH_MS);
        return () => clearInterval(timer);
    }, [router]);

    return null;
}
