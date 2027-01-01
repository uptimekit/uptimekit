"use client";

import {
    type ReactNode,
    type SyntheticEvent,
    useEffect,
    useState,
} from "react";
import type { PreviewDraft } from "./actions";

export const PREVIEW_READY = "status-page-preview-ready";

// Links and forms would lead to a page that doesn't exist. Stopping the event
// covers the mouse, the keyboard and the day panel, which React nests in here.
function stopLeaving(event: SyntheticEvent) {
    const target = event.target as Element;
    if (event.type === "submit" || target.closest("a, header button")) {
        event.preventDefault();
        event.stopPropagation();
    }
}

export function PreviewFrame({
    render,
}: {
    render: (draft: PreviewDraft) => Promise<ReactNode>;
}) {
    const [page, setPage] = useState<ReactNode>(null);

    useEffect(() => {
        let waiting: PreviewDraft | null = null;
        let isDrawing = false;

        // Actions run one after another, so drafts that were replaced while
        // one was being drawn are skipped instead of queued.
        const drawLatest = async () => {
            if (isDrawing) return;
            isDrawing = true;
            while (waiting) {
                const draft: PreviewDraft = waiting;
                waiting = null;
                try {
                    setPage(await render(draft));
                } catch {
                    // A short failure must not take away a working preview.
                    setPage(
                        (current) =>
                            current ?? (
                                <p className="p-6 text-sm">
                                    The preview could not be loaded.
                                </p>
                            ),
                    );
                }
            }
            isDrawing = false;
        };
        const handleMessage = ({ origin, source, data }: MessageEvent) => {
            if (origin !== location.origin || source !== parent) return;
            waiting = data as PreviewDraft;
            void drawLatest();
        };
        window.addEventListener("message", handleMessage);
        parent.postMessage(PREVIEW_READY, location.origin);
        return () => window.removeEventListener("message", handleMessage);
    }, [render]);

    return (
        <div
            onClickCapture={stopLeaving}
            onAuxClickCapture={stopLeaving}
            onSubmitCapture={stopLeaving}
        >
            {page}
        </div>
    );
}
