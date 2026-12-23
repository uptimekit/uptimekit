"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import Link from "next/link";
import {
    faArrowLeft,
    faBuilding,
    faBuildingFill,
    faChartColumn,
    faChartColumnFill,
    faGear,
    faGearFill,
    faNetworkWired,
    faNetworkWiredFill,
    faServer,
    faServerFill,
    faUsers,
    faUsersFill,
} from "@/components/icons";
import { type NavItem, SidebarNav } from "@/components/layout/sidebar-nav";
import { SidebarUserFooter } from "@/components/layout/sidebar-user-menu";
import {
    Sidebar,
    SidebarContent,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarRail,
} from "@/components/ui/sidebar";

const adminNav: NavItem[] = [
    {
        title: "Overview",
        url: "/admin",
        icon: faChartColumn,
        activeIcon: faChartColumnFill,
        exact: true,
    },
    {
        title: "Workers",
        url: "/admin/workers",
        icon: faServer,
        activeIcon: faServerFill,
    },
    {
        title: "Users",
        url: "/admin/users",
        icon: faUsers,
        activeIcon: faUsersFill,
    },
    {
        title: "Organizations",
        url: "/admin/organizations",
        icon: faBuilding,
        activeIcon: faBuildingFill,
    },
    {
        title: "Import",
        url: "/admin/import",
        icon: faNetworkWired,
        activeIcon: faNetworkWiredFill,
    },
    {
        title: "Settings",
        url: "/admin/settings",
        icon: faGear,
        activeIcon: faGearFill,
    },
];

export function AdminSidebar() {
    return (
        <Sidebar collapsible="icon" variant="inset">
            <SidebarHeader>
                <SidebarMenu>
                    <SidebarMenuItem>
                        <SidebarMenuButton
                            tooltip="Back to app"
                            render={
                                <Link href="/">
                                    <FontAwesomeIcon icon={faArrowLeft} />
                                    <span>Back to app</span>
                                </Link>
                            }
                        />
                    </SidebarMenuItem>
                </SidebarMenu>
            </SidebarHeader>
            <SidebarContent>
                <SidebarNav label="Admin" items={adminNav} />
            </SidebarContent>
            <SidebarUserFooter />
            <SidebarRail />
        </Sidebar>
    );
}
