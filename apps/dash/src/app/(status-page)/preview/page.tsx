import { normalizeStatusPageDesign } from "@/status-page/lib/status-page-config";
import { loadThemeComponent } from "@/status-page/lib/theme-loader";
import { ThemePageWrapper } from "@/status-page/themes/theme-page-wrapper";
import { buildSampleData, type SampleState } from "./sample-data";

// The settings form shows this page in a frame. It needs a signed-in user
// (proxy.ts), and only looks come from the address: links and custom CSS are
// left out, so nobody can hand out a link that runs or styles something.
function parseDesign(raw: string | undefined) {
    let design: unknown;
    try {
        design = JSON.parse(raw ?? "{}");
    } catch {
        design = {};
    }
    return {
        ...normalizeStatusPageDesign(design),
        websiteUrl: undefined,
        contactUrl: undefined,
        customCss: "",
    };
}

export default async function StatusPagePreview({
    searchParams,
}: {
    searchParams: Promise<{ state?: string; name?: string; design?: string }>;
}) {
    const { state, name, design: rawDesign } = await searchParams;
    const design = parseDesign(rawDesign);
    const ThemePage = await loadThemeComponent(design.themeId);
    const sampleState: SampleState =
        state === "incident" || state === "outage" ? state : "operational";

    return (
        // Its links and forms lead to a page that doesn't exist. The bars still work.
        <div className="[&_a]:pointer-events-none [&_header_button]:pointer-events-none">
            <ThemePageWrapper
                themeId={design.themeId}
                theme={design.theme}
                ThemeComponent={ThemePage}
                componentProps={{
                    data: buildSampleData(
                        design,
                        sampleState,
                        name || "Acme",
                        new Date(),
                    ),
                }}
            />
        </div>
    );
}
