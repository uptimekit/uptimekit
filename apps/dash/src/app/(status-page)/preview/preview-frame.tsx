"use client";

import {
    type ReactNode,
    type SyntheticEvent,
    useEffect,
    useRef,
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
    const latest = useRef(0);

    useEffect(() => {
        const handleMessage = async ({
            origin,
            source,
            data,
        }: MessageEvent) => {
            if (origin !== location.origin || source !== parent) return;
            const request = ++latest.current;
            const next = await render(data as PreviewDraft);
            // A slower answer to an older draft must not replace a newer one.
            if (request === latest.current) setPage(next);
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
