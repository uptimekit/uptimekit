"use client";

import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
    SidebarGroup,
    SidebarGroupContent,
    SidebarGroupLabel,
    SidebarMenu,
    SidebarMenuBadge,
    SidebarMenuButton,
    SidebarMenuItem,
} from "@/components/ui/sidebar";

export interface NavItem {
    title: string;
    url: Route;
    icon: IconDefinition;
    activeIcon: IconDefinition;
    /** Active on this page only, not on the pages below it. */
    exact?: boolean;
    count?: number;
}

export function SidebarNav({
    label,
    items,
}: {
    label: string;
    items: NavItem[];
}) {
    const pathname = usePathname();

    return (
        <SidebarGroup>
            <SidebarGroupLabel>{label}</SidebarGroupLabel>
            <SidebarGroupContent>
                <SidebarMenu>
                    {items.map((item) => {
                        const isActive = item.exact
                            ? pathname === item.url
                            : pathname.startsWith(item.url);
                        return (
                            <SidebarMenuItem key={item.url}>
                                <SidebarMenuButton
                                    isActive={isActive}
                                    tooltip={item.title}
                                    render={
                                        <Link
                                            href={item.url}
                                            aria-current={
                                                pathname === item.url
                                                    ? "page"
                                                    : undefined
                                            }
                                        >
                                            <FontAwesomeIcon
                                                icon={
                                                    isActive
                                                        ? item.activeIcon
                                                        : item.icon
                                                }
                                            />
                                            <span>{item.title}</span>
                                        </Link>
                                    }
                                />
                                {!!item.count && (
                                    <SidebarMenuBadge>
                                        {item.count}
                                    </SidebarMenuBadge>
                                )}
                            </SidebarMenuItem>
                        );
                    })}
                </SidebarMenu>
            </SidebarGroupContent>
        </SidebarGroup>
    );
}
