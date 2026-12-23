"use client";

import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import { OfflineWorkersBanner } from "@/components/admin/offline-workers-banner";
import { DashboardBreadcrumbs } from "@/components/layout/dashboard-breadcrumbs";
import { Separator } from "@/components/ui/separator";
import {
    SidebarInset,
    SidebarProvider,
    SidebarTrigger,
} from "@/components/ui/sidebar";

// Browsers only restore the window's scroll position, and here the panel scrolls.
function useRestoredScroll(pathname: string) {
    const scroller = useRef<HTMLDivElement>(null);
    const positions = useRef(new Map<string, number>());
    const isGoingBack = useRef(false);

    useEffect(() => {
        const handlePopState = () => {
            isGoingBack.current = true;
        };
        window.addEventListener("popstate", handlePopState);
        return () => window.removeEventListener("popstate", handlePopState);
    }, []);

    useLayoutEffect(() => {
        if (scroller.current) {
            scroller.current.scrollTop = isGoingBack.current
                ? (positions.current.get(pathname) ?? 0)
                : 0;
        }
        isGoingBack.current = false;
    }, [pathname]);

    return {
        ref: scroller,
        onScroll: () => {
            positions.current.set(pathname, scroller.current?.scrollTop ?? 0);
        },
    };
}

/** One big frame: the header sits on the surround and the page scrolls in the panel. */
export function AppShell({
    sidebar,
    defaultOpen,
    children,
}: {
    sidebar: ReactNode;
    defaultOpen: boolean;
    children: ReactNode;
}) {
    const scroll = useRestoredScroll(usePathname());

    return (
        <SidebarProvider className="h-dvh min-h-0" defaultOpen={defaultOpen}>
            {sidebar}
            <SidebarInset>
                <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-2 px-4 py-2">
                    <SidebarTrigger />
                    <Separator orientation="vertical" className="mx-1 h-4" />
                    <DashboardBreadcrumbs />
                    <div
                        id="dashboard-header-actions"
                        className="ml-auto flex shrink-0 items-center gap-2"
                    />
                </header>
                <div
                    {...scroll}
                    className="relative min-h-0 flex-1 overflow-y-auto rounded-t-xl border-t bg-background bg-clip-padding ps-4 pe-2.5 shadow-xs/5 [scrollbar-gutter:stable] md:rounded-xl md:border"
                >
                    <div className="mx-auto flex min-h-full w-full max-w-312 flex-col gap-6 py-6 has-data-full-width:max-w-none">
                        <OfflineWorkersBanner />
                        {children}
                    </div>
                </div>
            </SidebarInset>
        </SidebarProvider>
    );
}
