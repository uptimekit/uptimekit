import type { ReactNode } from "react";
import { toastManager } from "@/components/ui/toast";

interface ToastOptions {
    /** Reusing an id updates the visible toast instead of stacking a new one. */
    id?: string;
    title: ReactNode;
    description?: ReactNode;
}

interface ActionToastOptions extends ToastOptions {
    button: { title: ReactNode; onClick: () => void };
}

function notify(type: "success" | "error" | "info", options: ToastOptions) {
    return toastManager.add({ ...options, type });
}

/** App-wide notifications, rendered by the `ToastProvider` in the root providers. */
export const toast = {
    success: (options: ToastOptions) => notify("success", options),
    error: (options: ToastOptions) => notify("error", options),
    info: (options: ToastOptions) => notify("info", options),
    action: ({ button, ...options }: ActionToastOptions) =>
        toastManager.add({
            ...options,
            type: "error",
            actionProps: { children: button.title, onClick: button.onClick },
        }),
};
