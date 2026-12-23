"use client";

import { Autocomplete } from "@base-ui/react/autocomplete";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useEffectEvent, useState } from "react";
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
import { useCanManage } from "@/hooks/use-can-manage";
import { orpc } from "@/utils/orpc";

const TYPING_PAUSE_MS = 150;
const RESULTS_PER_GROUP = 20;

interface SearchItem {
    label: string;
    href: string;
    icon: IconDefinition;
    /** Members can only look, so they do not get these. */
    managersOnly?: boolean;
}

const pages: SearchItem[] = [
    { label: "Overview", href: "/", icon: faHouse },
    { label: "Monitors", href: "/monitors", icon: faSignal },
    { label: "Incidents", href: "/incidents", icon: faSiren },
    { label: "Status pages", href: "/status-pages", icon: faGaugeHigh },
    {
        label: "Notifications",
        href: "/integrations",
        icon: faBell,
        managersOnly: true,
    },
    { label: "Settings", href: "/settings", icon: faGear },
    {
        label: "Create monitor",
        href: "/monitors/new",
        icon: faPlus,
        managersOnly: true,
    },
    {
        label: "Report incident",
        href: "/incidents/new",
        icon: faPlus,
        managersOnly: true,
    },
];

function SearchList({ onClose }: { onClose: () => void }) {
    const canManage = useCanManage();
    const [text, setText] = useState("");
    const [query, setQuery] = useState("");

    useEffect(() => {
        const timer = setTimeout(() => setQuery(text.trim()), TYPING_PAUSE_MS);
        return () => clearTimeout(timer);
    }, [text]);

    // The server searches everything; the list below narrows it while you type.
    const input = { q: query || undefined, limit: RESULTS_PER_GROUP };
    const [monitors, incidents, statusPages] = [
        useQuery({
            ...orpc.monitors.list.queryOptions({ input }),
            placeholderData: keepPreviousData,
        }),
        useQuery({
            ...orpc.incidents.list.queryOptions({ input }),
            placeholderData: keepPreviousData,
        }),
        useQuery({
            ...orpc.statusPages.list.queryOptions({ input }),
            placeholderData: keepPreviousData,
        }),
    ];
    const isSearching =
        text.trim() !== query ||
        [monitors, incidents, statusPages].some(({ isFetching }) => isFetching);

    const groups = [
        {
            value: "Go to",
            items: pages.filter((page) => canManage || !page.managersOnly),
        },
        {
            value: "Monitors",
            items: (monitors.data?.items ?? []).map(
                (monitor): SearchItem => ({
                    label: monitor.name,
                    href: `/monitors/${monitor.id}`,
                    icon: faSignal,
                }),
            ),
        },
        {
            value: "Status pages",
            items: (statusPages.data?.items ?? []).map(
                (page): SearchItem => ({
                    label: page.name,
                    href: `/status-pages/${page.id}/settings`,
                    icon: faGaugeHigh,
                }),
            ),
        },
        {
            value: "Incidents",
            items: (incidents.data?.items ?? []).map(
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
            value={text}
            onValueChange={setText}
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
                {isSearching ? "Searching..." : "Nothing found."}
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

export function QuickSearchButton({ onClick }: { onClick: () => void }) {
    return (
        <SidebarMenuItem>
            <SidebarMenuButton
                tooltip="Search"
                aria-keyshortcuts="Control+K Meta+K"
                onClick={onClick}
            >
                <FontAwesomeIcon icon={faMagnifyingGlass} />
                <span className="flex-1">Search</span>
                <kbd className="rounded-sm bg-sidebar-accent px-1.5 py-0.5 font-sans text-xs group-data-[collapsible=icon]:hidden">
                    Ctrl K
                </kbd>
            </SidebarMenuButton>
        </SidebarMenuItem>
    );
}

export function QuickSearch({
    open,
    onOpenChange,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
        if (event.key === "k" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            onOpenChange(!open);
        }
    });

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => handleShortcut(event);
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, []);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent
                className="max-w-xl overflow-hidden"
                showCloseButton={false}
            >
                <DialogTitle className="sr-only">Search</DialogTitle>
                <SearchList onClose={() => onOpenChange(false)} />
            </DialogContent>
        </Dialog>
    );
}
