"use client";

import { type ReactNode, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

/** Puts a page's actions in the dashboard's top bar, where they never scroll away. */
export function DashboardHeaderActions({ children }: { children: ReactNode }) {
    const container = useSyncExternalStore(
        () => () => undefined,
        () => document.getElementById("dashboard-header-actions"),
        () => null,
    );

    return container ? createPortal(children, container) : null;
}
