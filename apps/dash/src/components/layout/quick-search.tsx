"use client";

import { Autocomplete } from "@base-ui/react/autocomplete";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
    faBell,
    faGaugeHigh,
    faGear,
    faHouse,
    faMagnifyingGlass,
    faPlus,
    faSignal,
    faSiren,
} from "@/components/icons";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { orpc } from "@/utils/orpc";

interface SearchItem {
    label: string;
    href: string;
    icon: IconDefinition;
}

const pages: SearchItem[] = [
    { label: "Overview", href: "/", icon: faHouse },
    { label: "Monitors", href: "/monitors", icon: faSignal },
    { label: "Incidents", href: "/incidents", icon: faSiren },
    { label: "Status pages", href: "/status-pages", icon: faGaugeHigh },
    { label: "Notifications", href: "/integrations", icon: faBell },
    { label: "Settings", href: "/settings", icon: faGear },
    { label: "Create monitor", href: "/monitors/new", icon: faPlus },
    { label: "Report incident", href: "/incidents/new", icon: faPlus },
];

function SearchList({ onClose }: { onClose: () => void }) {
    const { data: monitors } = useQuery(
        orpc.monitors.list.queryOptions({ input: { limit: 1000 } }),
    );
    const { data: incidents } = useQuery(
        orpc.incidents.list.queryOptions({ input: { limit: 50 } }),
    );
    const { data: statusPages } = useQuery(
        orpc.statusPages.list.queryOptions({ input: { limit: 50 } }),
    );

    const groups = [
        { value: "Go to", items: pages },
        {
            value: "Monitors",
            items: (monitors?.items ?? []).map(
                (monitor): SearchItem => ({
                    label: monitor.name,
                    href: `/monitors/${monitor.id}`,
                    icon: faSignal,
                }),
            ),
        },
        {
            value: "Status pages",
            items: (statusPages?.items ?? []).map(
                (page): SearchItem => ({
                    label: page.name,
                    href: `/status-pages/${page.id}/settings`,
                    icon: faGaugeHigh,
                }),
            ),
        },
        {
            value: "Incidents",
            items: (incidents?.items ?? []).map(
                (incident): SearchItem => ({
                    label: incident.title,
                    href: `/incidents/${incident.id}`,
                    icon: faSiren,
                }),
            ),
        },
    ].filter((group) => group.items.length > 0);

    return (
        <Autocomplete.Root
            inline
            open
            autoHighlight="always"
            keepHighlight
            items={groups}
            itemToStringValue={(item: SearchItem) => item.label}
        >
            <div className="flex items-center gap-2.5 border-b px-4">
                <FontAwesomeIcon
                    icon={faMagnifyingGlass}
                    className="size-4 shrink-0 text-muted-foreground"
                />
                <Autocomplete.Input
                    aria-label="Search"
                    autoFocus
                    className="h-12 w-full bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"
                    placeholder="Search monitors, incidents and pages"
                />
            </div>
            <Autocomplete.Empty className="p-8 text-center text-muted-foreground text-sm empty:p-0">
                Nothing found.
            </Autocomplete.Empty>
            <Autocomplete.List className="max-h-[min(24rem,60svh)] scroll-py-2 overflow-y-auto p-2 empty:p-0">
                {(group: (typeof groups)[number]) => (
                    <Autocomplete.Group key={group.value} items={group.items}>
                        <Autocomplete.GroupLabel className="px-2 py-1.5 font-medium text-muted-foreground text-xs">
                            {group.value}
                        </Autocomplete.GroupLabel>
                        <Autocomplete.Collection>
                            {(item: SearchItem) => (
                                <Autocomplete.Item
                                    key={item.href}
                                    value={item}
                                    className="flex h-9 cursor-default select-none items-center gap-2.5 rounded-lg px-2 text-sm outline-none data-highlighted:bg-accent"
                                    onClick={onClose}
                                    render={<Link href={item.href as Route} />}
                                >
                                    <FontAwesomeIcon
                                        icon={item.icon}
                                        className="size-4 shrink-0 text-muted-foreground"
                                    />
                                    <span className="truncate">
                                        {item.label}
                                    </span>
                                </Autocomplete.Item>
                            )}
                        </Autocomplete.Collection>
                    </Autocomplete.Group>
                )}
            </Autocomplete.List>
        </Autocomplete.Root>
    );
}

export function QuickSearch() {
    const [isOpen, setIsOpen] = useState(false);

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "k" && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                setIsOpen((open) => !open);
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, []);

    return (
        <SidebarMenuItem>
            <SidebarMenuButton
                tooltip="Search"
                aria-keyshortcuts="Control+K Meta+K"
                onClick={() => setIsOpen(true)}
            >
                <FontAwesomeIcon icon={faMagnifyingGlass} />
                <span className="flex-1">Search</span>
                <kbd className="rounded-sm bg-sidebar-accent px-1.5 py-0.5 font-sans text-xs group-data-[collapsible=icon]:hidden">
                    Ctrl K
                </kbd>
            </SidebarMenuButton>
            <Dialog open={isOpen} onOpenChange={setIsOpen}>
                <DialogContent
                    className="max-w-xl overflow-hidden"
                    showCloseButton={false}
                >
                    <DialogTitle className="sr-only">Search</DialogTitle>
                    <SearchList onClose={() => setIsOpen(false)} />
                </DialogContent>
            </Dialog>
        </SidebarMenuItem>
    );
}
