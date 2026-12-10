"use client";

import {
    faChartColumn,
    faChevronLeft,
    faGear,
    faNetworkWired,
    faServer,
    faShieldHalved,
    faUsers,
} from "@fortawesome/free-solid-svg-icons";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type * as React from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { FontAwesomeIcon } from "@/components/ui/font-awesome-icon";
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupContent,
    SidebarGroupLabel,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarRail,
    SidebarSeparator,
} from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { useHydrated } from "@/hooks/use-hydrated";
import { authClient } from "@/lib/auth-client";

// Admin Navigation items
const adminNav = [
    {
        title: "Overview",
        url: "/admin",
        icon: faChartColumn,
    },
    {
        title: "Workers",
        url: "/admin/workers",
        icon: faServer,
    },
    {
        title: "Users",
        url: "/admin/users",
        icon: faUsers,
    },
    {
        title: "Organizations",
        url: "/admin/organizations",
        icon: faShieldHalved,
    },
    {
        title: "Import",
        url: "/admin/import",
        icon: faNetworkWired,
    },
    {
        title: "Settings",
        url: "/admin/settings",
        icon: faGear,
    },
] as const;

export function AdminSidebar({
    ...props
}: React.ComponentProps<typeof Sidebar>) {
    const pathname = usePathname();

    return (
        <Sidebar collapsible="icon" variant="inset" {...props}>
            <SidebarHeader>
                <SidebarMenu>
                    <SidebarMenuItem>
                        <SidebarMenuButton
                            size="lg"
                            tooltip="Back to App"
                            className="group-data-[collapsible=icon]:justify-center"
                            render={<Link href="/" />}
                        >
                            <div className="flex aspect-square size-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground group-data-[collapsible=icon]:size-6">
                                <FontAwesomeIcon
                                    icon={faChevronLeft}
                                    className="size-4"
                                />
                            </div>
                            <div className="grid flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
                                <span className="truncate font-semibold">
                                    Back to App
                                </span>
                                <span className="truncate text-xs">
                                    Exit admin area
                                </span>
                            </div>
                        </SidebarMenuButton>
                    </SidebarMenuItem>
                </SidebarMenu>
            </SidebarHeader>
            <SidebarContent>
                <SidebarGroup>
                    <SidebarGroupLabel>Administration</SidebarGroupLabel>
                    <SidebarGroupContent>
                        <SidebarMenu>
                            {adminNav.map((item) => (
                                <SidebarMenuItem key={item.title}>
                                    <SidebarMenuButton
                                        isActive={
                                            item.url === "/admin"
                                                ? pathname === "/admin"
                                                : pathname.startsWith(item.url)
                                        }
                                        tooltip={item.title}
                                        render={<Link href={item.url} />}
                                    >
                                        <FontAwesomeIcon icon={item.icon} />
                                        <span>{item.title}</span>
                                    </SidebarMenuButton>
                                </SidebarMenuItem>
                            ))}
                        </SidebarMenu>
                    </SidebarGroupContent>
                </SidebarGroup>
            </SidebarContent>
            <SidebarSeparator />
            <SidebarFooter>
                <SidebarMenu>
                    <SidebarMenuItem>
                        <AdminUserMenu />
                    </SidebarMenuItem>
                </SidebarMenu>
            </SidebarFooter>
            <SidebarRail />
        </Sidebar>
    );
}

function AdminUserMenu() {
    const isMounted = useHydrated();
    const { data: session, isPending } = authClient.useSession();

    if (!isMounted || isPending) {
        return <Skeleton className="h-12 w-full rounded-lg" />;
    }

    if (!session) return null;

    return (
        <SidebarMenuButton
            size="lg"
            tooltip={`Admin (${session.user.email})`}
            className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground group-data-[collapsible=icon]:justify-center"
        >
            <Avatar className="h-8 w-8 shrink-0 rounded-lg group-data-[collapsible=icon]:size-6">
                <AvatarImage
                    src={session.user.image || ""}
                    alt={session.user.name}
                />
                <AvatarFallback className="rounded-lg">
                    {session.user.name.slice(0, 2).toUpperCase()}
                </AvatarFallback>
            </Avatar>
            <div className="grid flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
                <span className="truncate font-semibold text-red-500">
                    Admin Mode
                </span>
                <span className="truncate text-xs">{session.user.email}</span>
            </div>
        </SidebarMenuButton>
    );
}
