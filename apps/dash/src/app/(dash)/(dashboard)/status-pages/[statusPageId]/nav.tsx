"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useQuery } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { faUpRightFromSquare } from "@/components/icons";
import { DashboardHeaderActions } from "@/components/layout/dashboard-header-actions";
import { useStatusPageDomain } from "@/components/providers/status-page-domain-provider";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTab } from "@/components/ui/tabs";
import { getStatusPageUrl } from "@/lib/status-page-url";
import { orpc } from "@/utils/orpc";

interface NavItem {
    title: string;
    href: string;
    disabled?: boolean;
}

const items: NavItem[] = [
    {
        title: "Settings",
        href: "settings",
    },
    {
        title: "Structure",
        href: "structure",
    },
    {
        title: "Status updates",
        href: "status-updates",
    },
    {
        title: "Subscribers",
        href: "subscribers",
    },
    {
        title: "Badge",
        href: "badge",
    },
    {
        title: "Translations",
        href: "translations",
        disabled: true,
    },
];

export function StatusPageNav({ statusPageId }: { statusPageId: string }) {
    const pathname = usePathname();
    const router = useRouter();

    const domain = useStatusPageDomain();
    const { data: page } = useQuery(
        orpc.statusPages.get.queryOptions({ input: { id: statusPageId } }),
    );

    const activeTab =
        items.find((item) => pathname?.endsWith(`/${item.href}`))?.href ??
        items[0]?.href;

    return (
        <>
            <h1 className="sr-only">{page?.name ?? "Status page"}</h1>
            {page && (
                <DashboardHeaderActions>
                    <Button
                        variant="outline"
                        render={
                            // biome-ignore lint/a11y/useAnchorContent: Button adds the text
                            <a
                                href={getStatusPageUrl(page, domain)}
                                target="_blank"
                                rel="noreferrer"
                            />
                        }
                    >
                        Open page
                        <FontAwesomeIcon icon={faUpRightFromSquare} />
                    </Button>
                </DashboardHeaderActions>
            )}
            <Tabs value={activeTab}>
                <TabsList variant="underline">
                    {items.map((item) => {
                        const tabProps = item.disabled
                            ? { disabled: true }
                            : {
                                  onClick: () =>
                                      router.push(
                                          `/status-pages/${statusPageId}/${item.href}` as any,
                                      ),
                              };

                        return (
                            <TabsTab
                                key={item.href}
                                value={item.href}
                                {...tabProps}
                            >
                                {item.title}
                            </TabsTab>
                        );
                    })}
                </TabsList>
            </Tabs>
        </>
    );
}
