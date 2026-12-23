"use server";

import { auth } from "@uptimekit/auth";
import { headers } from "next/headers";
import { normalizeStatusPageDesign } from "@/status-page/lib/status-page-config";
import { loadThemeComponent } from "@/status-page/lib/theme-loader";
import { ThemePageWrapper } from "@/status-page/themes/theme-page-wrapper";
import { buildSampleData, type SampleState } from "./sample-data";

export interface PreviewDraft {
    state: SampleState;
    name: string;
    design: unknown;
}

/** Draws unsaved settings. An action, so drafts travel in the body and never in an address or a log. */
export async function renderPreview(draft: PreviewDraft) {
    // An action can be called from any page, so the check in proxy.ts is not enough.
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session) return null;

    const design = {
        ...normalizeStatusPageDesign(draft.design),
        customCss: "",
    };

    return (
        <ThemePageWrapper
            // Some themes read this only once, so a change has to start them over.
            key={`${design.defaultSectionCollapsible}-${design.defaultSectionCollapsed}`}
            themeId={design.themeId}
            theme={design.theme}
            ThemeComponent={await loadThemeComponent(design.themeId)}
            componentProps={{
                data: buildSampleData({
                    design,
                    state: draft.state,
                    name: draft.name || "Acme",
                    now: new Date(),
                }),
            }}
        />
    );
}
