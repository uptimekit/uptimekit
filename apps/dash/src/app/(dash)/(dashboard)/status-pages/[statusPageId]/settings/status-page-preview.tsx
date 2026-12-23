"use client";

import { useEffect, useRef, useState } from "react";
import { useWatch } from "react-hook-form";
import { PREVIEW_READY } from "@/app/(status-page)/preview/preview-frame";
import { Tabs, TabsList, TabsTab } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import type { SettingsFormApi } from "./settings-form";

const TYPING_PAUSE_MS = 400;
// Narrower than this and themes switch to their phone layout.
const DESKTOP_WIDTH = 1100;

/** The page with these settings and sample data, before anything is saved. */
export function StatusPagePreview({ form }: { form: SettingsFormApi }) {
    const [state, setState] = useState("incident");
    const [device, setDevice] = useState("desktop");
    const values = useWatch({ control: form.control });
    const frame = useRef<HTMLIFrameElement>(null);
    const box = useRef<HTMLDivElement>(null);
    const [boxWidth, setBoxWidth] = useState(DESKTOP_WIDTH);
    const scale =
        device === "desktop" ? Math.min(1, boxWidth / DESKTOP_WIDTH) : 1;
    const draft = JSON.stringify({
        state,
        name: values.name ?? "",
        design: {
            themeId: values.themeId,
            theme: values.theme,
            logoUrl: values.logoUrl,
            websiteUrl: values.websiteUrl,
            contactUrl: values.contactUrl,
            headerLayout: values.headerLayout,
            barStyle: values.barStyle,
            barDays: Number(values.barDays),
            percentDigits: values.percentDigits,
            defaultSectionCollapsible: values.defaultSectionCollapsible,
            defaultSectionCollapsed: values.defaultSectionCollapsed,
            beacon: values.beacon,
            uppies: values.uppies,
        },
    });

    useEffect(() => {
        if (!box.current) return;
        const observer = new ResizeObserver(([entry]) =>
            setBoxWidth(entry.contentRect.width),
        );
        observer.observe(box.current);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        const send = () =>
            frame.current?.contentWindow?.postMessage(
                JSON.parse(draft),
                location.origin,
            );
        const handleMessage = ({ source, data }: MessageEvent) => {
            if (
                source === frame.current?.contentWindow &&
                data === PREVIEW_READY
            ) {
                send();
            }
        };
        window.addEventListener("message", handleMessage);
        const timer = setTimeout(send, TYPING_PAUSE_MS);
        return () => {
            window.removeEventListener("message", handleMessage);
            clearTimeout(timer);
        };
    }, [draft]);

    return (
        <section className="@5xl:sticky @5xl:top-6 @5xl:col-start-2 @5xl:row-start-1 flex @5xl:h-[calc(100dvh-8rem)] h-180 @5xl:min-h-96 min-w-0 flex-col gap-4">
            <div className="flex flex-wrap items-center gap-3">
                <div className="mr-auto space-y-2">
                    <h2 className="font-semibold text-lg leading-none tracking-tight">
                        Preview
                    </h2>
                    <p className="text-muted-foreground text-sm">
                        Sample data with your settings. Custom CSS shows on the
                        real page only.
                    </p>
                </div>
                <Tabs value={state} onValueChange={setState}>
                    <TabsList aria-label="Page state">
                        <TabsTab value="operational">All clear</TabsTab>
                        <TabsTab value="incident">Incident</TabsTab>
                        <TabsTab value="outage">Outage</TabsTab>
                    </TabsList>
                </Tabs>
                <Tabs value={device} onValueChange={setDevice}>
                    <TabsList aria-label="Screen size">
                        <TabsTab value="desktop">Desktop</TabsTab>
                        <TabsTab value="phone">Phone</TabsTab>
                    </TabsList>
                </Tabs>
            </div>
            <div
                ref={box}
                className={cn(
                    "mx-auto min-h-0 w-full flex-1 overflow-hidden rounded-xl border",
                    device === "phone" && "max-w-[390px]",
                )}
            >
                <iframe
                    title="Status page preview"
                    ref={frame}
                    src="/preview"
                    className="block origin-top-left bg-background"
                    style={{
                        width: `${100 / scale}%`,
                        height: `${100 / scale}%`,
                        transform: `scale(${scale})`,
                    }}
                />
            </div>
        </section>
    );
}
