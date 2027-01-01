"use server";

import { MAX_LINKED_STATUS_PAGES } from "@uptimekit/api/lib/status-page-links";
import { prepareStatusPageData } from "@/status-page/lib/data-preparer";
import { getStatusPageBySlug } from "@/status-page/lib/db-queries";
import { toLinkedStatusPage } from "@/status-page/lib/linked-pages";
import { loadThemeComponent } from "@/status-page/lib/theme-loader";
import { ThemePageWrapper } from "@/status-page/themes/theme-page-wrapper";
import { getServerOrpc } from "@/utils/orpc.server";

export interface PreviewDraft {
    statusPageId: string;
    name: string;
    design: Record<string, unknown>;
    linkedStatusPageIds: string[];
}

// An action can be called from any page, so the check in proxy.ts is not enough.
// This procedure only returns pages of the caller's own organization.
async function getOwnStatusPage(id: string) {
    const { slug } = await getServerOrpc().statusPages.get.call({ id });
    return getStatusPageBySlug(slug);
}

async function getDraftLinkedPages(ids: string[]) {
    const pages = await Promise.all(
        ids.slice(0, MAX_LINKED_STATUS_PAGES).map(async (id) => {
            // A linked page may have been deleted since the form was opened.
            const page = await getOwnStatusPage(id).catch(() => undefined);
            return page ? [await toLinkedStatusPage(page)] : [];
        }),
    );
    return pages.flat();
}

/** Draws the real page with unsaved settings. An action, so drafts travel in the body and never in an address or a log. */
export async function renderPreview(draft: PreviewDraft) {
    const page = await getOwnStatusPage(draft.statusPageId);
    if (!page) return null;

    // Not the cached page data: that belongs to the saved settings.
    const [data, linkedPages] = await Promise.all([
        prepareStatusPageData(
            {
                ...page,
                name: draft.name || page.name,
                design: { ...(page.design as object | null), ...draft.design },
            },
            page.slug,
        ),
        getDraftLinkedPages(draft.linkedStatusPageIds),
    ]);
    const { themeId, theme } = data.config.design;

    return (
        <ThemePageWrapper
            themeId={themeId}
            theme={theme}
            ThemeComponent={await loadThemeComponent(themeId)}
            componentProps={{ data: { ...data, linkedPages } }}
        />
    );
}
