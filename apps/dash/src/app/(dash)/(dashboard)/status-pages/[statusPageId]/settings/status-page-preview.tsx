"use client";

import { useEffect, useState } from "react";
import { useWatch } from "react-hook-form";
import { Tabs, TabsList, TabsTab } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import type { SettingsFormApi } from "./settings-form";

const TYPING_PAUSE_MS = 400;

/** The page with these settings and sample data, before anything is saved. */
export function StatusPagePreview({ form }: { form: SettingsFormApi }) {
    const [state, setState] = useState("incident");
    const [device, setDevice] = useState("desktop");
    const values = useWatch({ control: form.control });
    const query = new URLSearchParams({
        state,
        name: values.name ?? "",
        design: JSON.stringify({
            themeId: values.themeId,
            theme: values.theme,
            logoUrl: values.logoUrl,
            headerLayout: values.headerLayout,
            barStyle: values.barStyle,
            barDays: Number(values.barDays),
            percentDigits: values.percentDigits,
            beacon: values.beacon,
            uppies: values.uppies,
        }),
    }).toString();
    const [shownQuery, setShownQuery] = useState(query);

    useEffect(() => {
        const timer = setTimeout(() => setShownQuery(query), TYPING_PAUSE_MS);
        return () => clearTimeout(timer);
    }, [query]);

    return (
        <section className="space-y-4">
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
            <iframe
                title="Status page preview"
                src={`/preview?${shownQuery}`}
                className={cn(
                    "mx-auto block h-[720px] w-full rounded-xl border bg-background",
                    device === "phone" && "max-w-[390px]",
                )}
            />
        </section>
    );
}
