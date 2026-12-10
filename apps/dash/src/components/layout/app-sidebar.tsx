"use client";

import {
    faCaretDown,
    faChevronDown,
    faGaugeHigh,
    faGear,
    faGrip,
    faPlus,
    faRightFromBracket,
    faShieldHalved,
    faSignal,
    faTriangleExclamation,
    faUser,
} from "@fortawesome/free-solid-svg-icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as React from "react";
import { CreateOrganizationDialog } from "@/components/layout/create-organization-dialog";
import {
    SidebarActiveIncidents,
    SidebarMonitors,
} from "@/components/layout/sidebar-resources";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
    useSidebar,
} from "@/components/ui/sidebar";
import { useHydrated } from "@/hooks/use-hydrated";
import { authClient } from "@/lib/auth-client";
import { orpc } from "@/utils/orpc";

// import { UserMenu } from "@/components/layout/user-menu"; // Unused as we defined a local component for now to match structure

// Navigation items
const mainNav = [
    {
        title: "Incidents",
        url: "/",
        icon: faTriangleExclamation,
    },
    {
        title: "Monitors",
        url: "/monitors",
        icon: faSignal,
    },
    {
        title: "Status Pages",
        url: "/status-pages",
        icon: faGaugeHigh,
    },
    {
        title: "Notifications",
        url: "/integrations",
        icon: faGrip,
    },
];

const configNav = [
    {
        title: "Settings",
        url: "/settings",
        icon: faGear,
    },
    {
        title: "Admin",
        url: "/admin",
        icon: faShieldHalved,
    },
];

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
    const pathname = usePathname();
    const router = useRouter(); // Use useRouter from next/navigation
    const queryClient = useQueryClient();
    const [showCreateOrgModal, setShowCreateOrgModal] = React.useState(false);
    const { setOpenMobile } = useSidebar();
    const isMounted = useHydrated();

    const { data: organizations, isPending: isLoadingOrgs } =
        authClient.useListOrganizations();
    const { data: activeOrg } = authClient.useActiveOrganization();
    const { data: session } = authClient.useSession();

    const displayedOrganizations = isMounted ? organizations : undefined;
    const displayedActiveOrg = isMounted ? activeOrg : undefined;
    const displayedSession = isMounted ? session : undefined;
    const isGlobalAdmin = displayedSession?.user?.role === "admin";
    const organizationSettingsUrl = displayedActiveOrg?.id
        ? `/organization/${displayedActiveOrg.id}/settings`
        : "/settings";
    const { data: appVersion } = useQuery(orpc.getVersion.queryOptions());
    const hasUpdate = appVersion?.isLatest === false;

    // Use organization info safely
    // Note: Better-auth might return null/undefined while loading
    const currentOrgName = displayedActiveOrg?.name || "Select Organization";

    return (
        <>
            <Sidebar collapsible="icon" {...props} variant="inset">
                <SidebarHeader>
                    <SidebarMenu>
                        <SidebarMenuItem>
                            <DropdownMenu>
                                <DropdownMenuTrigger
                                    render={
                                        <SidebarMenuButton
                                            size="lg"
                                            tooltip={currentOrgName}
                                            className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground group-data-[collapsible=icon]:justify-center"
                                        />
                                    }
                                >
                                    <div className="flex aspect-square size-8 shrink-0 items-center justify-center overflow-hidden rounded-lg group-data-[collapsible=icon]:size-6">
                                        <Image
                                            src={
                                                displayedActiveOrg?.logo ||
                                                "https://r2.uptimekit.dev/logos/uptimekit.svg"
                                            }
                                            alt={currentOrgName}
                                            width={50}
                                            height={50}
                                            className="size-full object-cover"
                                        />
                                    </div>
                                    <div className="grid flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
                                        <span className="truncate font-semibold">
                                            {currentOrgName}
                                        </span>
                                        <span className="truncate text-xs">
                                            {displayedActiveOrg?.slug ||
                                                "Organization"}
                                        </span>
                                    </div>
                                    <FontAwesomeIcon
                                        icon={faChevronDown}
                                        className="group-data-[collapsible=icon]:hidden! ml-auto shrink-0"
                                    />
                                </DropdownMenuTrigger>
                                <DropdownMenuContent
                                    className="w-(--anchor-width) min-w-56 rounded-lg"
                                    align="start"
                                    side="bottom"
                                    sideOffset={4}
                                >
                                    <DropdownMenuLabel className="text-muted-foreground text-xs">
                                        Organizations
                                    </DropdownMenuLabel>
                                    {!isMounted || isLoadingOrgs ? (
                                        <DropdownMenuItem disabled>
                                            Loading...
                                        </DropdownMenuItem>
                                    ) : (
                                        displayedOrganizations?.map((org) => (
                                            <DropdownMenuItem
                                                key={org.id}
                                                onClick={() => {
                                                    authClient.organization.setActive(
                                                        {
                                                            organizationId:
                                                                org.id,
                                                        },
                                                        {
                                                            onSuccess:
                                                                async () => {
                                                                    await queryClient.invalidateQueries();
                                                                    router.refresh();
                                                                    router.push(
                                                                        "/",
                                                                    );
                                                                },
                                                        },
                                                    );
                                                }}
                                                className="gap-2 p-2"
                                            >
                                                <div className="flex size-6 items-center justify-center overflow-hidden rounded-sm border">
                                                    <Image
                                                        src={
                                                            org.logo ||
                                                            "https://r2.uptimekit.dev/logos/uptimekit.svg"
                                                        }
                                                        alt={org.name}
                                                        width={24}
                                                        height={24}
                                                        className="size-full object-cover"
                                                    />
                                                </div>
                                                {org.name}
                                                {displayedActiveOrg?.id ===
                                                    org.id && (
                                                    <span className="ml-auto text-muted-foreground text-xs">
                                                        Active
                                                    </span>
                                                )}
                                            </DropdownMenuItem>
                                        ))
                                    )}
                                    {isGlobalAdmin && (
                                        <>
                                            <DropdownMenuSeparator />
                                            <DropdownMenuItem
                                                className="cursor-pointer gap-2 p-2"
                                                onSelect={() => {
                                                    setOpenMobile(false);
                                                    setShowCreateOrgModal(true);
                                                }}
                                            >
                                                <div className="flex size-6 items-center justify-center rounded-md border bg-background">
                                                    <FontAwesomeIcon
                                                        icon={faPlus}
                                                        className="size-4"
                                                    />
                                                </div>
                                                <div className="font-medium text-muted-foreground">
                                                    Add Organization
                                                </div>
                                            </DropdownMenuItem>
                                        </>
                                    )}
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </SidebarMenuItem>
                    </SidebarMenu>
                </SidebarHeader>
                <SidebarContent className="overflow-x-hidden">
                    <SidebarGroup>
                        <SidebarGroupLabel>Main</SidebarGroupLabel>
                        <SidebarGroupContent>
                            <SidebarMenu>
                                {mainNav
                                    .filter((item) => {
                                        if (item.title === "Notifications") {
                                            const members =
                                                displayedActiveOrg?.members;
                                            const role = members?.find(
                                                (m) =>
                                                    m.userId ===
                                                    displayedSession?.user?.id,
                                            )?.role;
                                            return (
                                                role === "owner" ||
                                                role === "admin"
                                            );
                                        }
                                        return true;
                                    })
                                    .map((item) => (
                                        <SidebarMenuItem key={item.title}>
                                            <SidebarMenuButton
                                                isActive={
                                                    item.url === "/"
                                                        ? pathname === "/"
                                                        : pathname.startsWith(
                                                              item.url,
                                                          )
                                                }
                                                tooltip={item.title}
                                                render={
                                                    <Link
                                                        href={item.url as any}
                                                    >
                                                        <FontAwesomeIcon
                                                            icon={item.icon}
                                                        />
                                                        <span>
                                                            {item.title}
                                                        </span>
                                                    </Link>
                                                }
                                            />
                                        </SidebarMenuItem>
                                    ))}
                            </SidebarMenu>
                        </SidebarGroupContent>
                    </SidebarGroup>
                    <SidebarActiveIncidents />
                    <SidebarMonitors />
                    <SidebarSeparator />
                    <SidebarGroup>
                        <SidebarGroupLabel>Configuration</SidebarGroupLabel>
                        <SidebarGroupContent>
                            <SidebarMenu>
                                {configNav
                                    .filter(
                                        (item) =>
                                            item.title !== "Admin" ||
                                            displayedSession?.user?.role ===
                                                "admin",
                                    )
                                    .map((item) => (
                                        <SidebarMenuItem key={item.title}>
                                            <SidebarMenuButton
                                                isActive={
                                                    item.title ===
                                                    "Organization"
                                                        ? pathname.startsWith(
                                                              "/organization/",
                                                          )
                                                        : pathname.startsWith(
                                                              item.url,
                                                          )
                                                }
                                                tooltip={item.title}
                                                render={
                                                    <Link
                                                        href={
                                                            (item.title ===
                                                            "Organization"
                                                                ? organizationSettingsUrl
                                                                : item.url) as any
                                                        }
                                                    >
                                                        <FontAwesomeIcon
                                                            icon={item.icon}
                                                        />
                                                        <span>
                                                            {item.title}
                                                        </span>
                                                    </Link>
                                                }
                                            />
                                        </SidebarMenuItem>
                                    ))}
                            </SidebarMenu>
                        </SidebarGroupContent>
                    </SidebarGroup>
                </SidebarContent>
                <SidebarFooter>
                    <SidebarMenu>
                        <SidebarMenuItem>
                            <UserMenuComponent />
                        </SidebarMenuItem>
                    </SidebarMenu>
                    {appVersion && (
                        <div className="px-2 text-center text-muted-foreground text-xs group-data-[collapsible=icon]:hidden">
                            v{appVersion.version}
                            {hasUpdate && (
                                <span className="ml-2 text-warning-foreground">
                                    Update available
                                </span>
                            )}
                        </div>
                    )}
                </SidebarFooter>
                <SidebarRail />
            </Sidebar>
            {isGlobalAdmin && (
                <CreateOrganizationDialog
                    open={showCreateOrgModal}
                    setOpen={setShowCreateOrgModal}
                />
            )}
        </>
    );
}

// Inline adaptation of UserMenu for Sidebar context if needed, or we can import the existing one.
// The existing UserMenu returns a DropdownMenu directly. We want to style the trigger to look like a SidebarMenuButton.
// Let's create a wrapper or modify UserMenu. For now, I'll create a local wrapper that uses the same logic.

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";

function UserMenuComponent() {
    const router = useRouter();
    const isMounted = useHydrated();
    const { data: session, isPending } = authClient.useSession();

    if (!isMounted || isPending) {
        return <Skeleton className="h-12 w-full rounded-lg" />;
    }

    if (!session) return null; // Should not happen in dashboard

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <SidebarMenuButton
                        size="lg"
                        tooltip={`${session.user.name} (${session.user.email})`}
                        className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground group-data-[collapsible=icon]:justify-center"
                    />
                }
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
                    <span className="truncate font-semibold">
                        {session.user.name}
                    </span>
                    <span className="truncate text-xs">
                        {session.user.email}
                    </span>
                </div>
                <FontAwesomeIcon
                    icon={faCaretDown}
                    className="group-data-[collapsible=icon]:hidden! ml-auto size-4 shrink-0 in-data-popup-open:rotate-180 transition-transform"
                />
            </DropdownMenuTrigger>
            <DropdownMenuContent
                className="w-(--anchor-width) min-w-56"
                side="bottom"
                align="end"
                sideOffset={4}
            >
                <DropdownMenuLabel className="p-0 font-normal">
                    <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                        <Avatar className="h-8 w-8">
                            <AvatarImage
                                src={session.user.image || ""}
                                alt={session.user.name}
                            />
                            <AvatarFallback className="">
                                {session.user.name.slice(0, 2).toUpperCase()}
                            </AvatarFallback>
                        </Avatar>
                        <div className="grid flex-1 text-left text-sm leading-tight">
                            <span className="truncate font-semibold">
                                {session.user.name}
                            </span>
                            <span className="truncate text-xs">
                                {session.user.email}
                            </span>
                        </div>
                    </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem render={<Link href={"/settings" as any} />}>
                    <FontAwesomeIcon icon={faUser} className="mr-2 h-4 w-4" />
                    Settings
                </DropdownMenuItem>
                <DropdownMenuItem
                    render={<Link href={"/organization" as any} />}
                >
                    <FontAwesomeIcon icon={faUser} className="mr-2 h-4 w-4" />
                    Organization
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                    variant="destructive"
                    onClick={() => {
                        authClient.signOut({
                            fetchOptions: {
                                onSuccess: () => {
                                    router.push("/");
                                },
                            },
                        });
                    }}
                >
                    <FontAwesomeIcon
                        icon={faRightFromBracket}
                        className="mr-2 h-4 w-4"
                    />
                    Log out
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
