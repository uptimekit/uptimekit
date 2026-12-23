"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
    faBell,
    faBellFill,
    faCheck,
    faChevronDown,
    faGaugeHigh,
    faGaugeHighFill,
    faGear,
    faGearFill,
    faHouse,
    faHouseFill,
    faPlus,
    faShieldHalved,
    faShieldHalvedFill,
    faSignal,
    faSignalFill,
    faSiren,
    faSirenFill,
} from "@/components/icons";
import { CreateOrganizationDialog } from "@/components/layout/create-organization-dialog";
import {
    QuickSearch,
    QuickSearchButton,
} from "@/components/layout/quick-search";
import { type NavItem, SidebarNav } from "@/components/layout/sidebar-nav";
import { SidebarUserFooter } from "@/components/layout/sidebar-user-menu";
import { Logo } from "@/components/logo";
import { NameAvatar } from "@/components/name-avatar";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuGroupLabel,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
    Sidebar,
    SidebarContent,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarRail,
    SidebarSeparator,
    useSidebar,
} from "@/components/ui/sidebar";
import { useCanManage } from "@/hooks/use-can-manage";
import { useHydrated } from "@/hooks/use-hydrated";
import { useOpenIncidents } from "@/hooks/use-open-incidents";
import { authClient } from "@/lib/auth-client";
import { orpc } from "@/utils/orpc";

function OrganizationPicture({
    organization,
    className,
}: {
    organization: { name: string; logo?: string | null };
    className?: string;
}) {
    return (
        <Avatar className={className}>
            <AvatarImage src={organization.logo || ""} alt="" />
            <AvatarFallback className="overflow-hidden rounded-[inherit]">
                <NameAvatar name={organization.name} />
            </AvatarFallback>
        </Avatar>
    );
}

function OrganizationSwitcher({ onCreate }: { onCreate?: () => void }) {
    const router = useRouter();
    const queryClient = useQueryClient();
    const { data: organizations } = authClient.useListOrganizations();
    const isMounted = useHydrated();
    const { data } = authClient.useActiveOrganization();
    const active = isMounted ? data : undefined;
    const name = active?.name ?? "Select organization";

    const switchTo = (organizationId: string) =>
        authClient.organization.setActive(
            { organizationId },
            {
                onSuccess: async () => {
                    await queryClient.invalidateQueries();
                    router.refresh();
                    router.push("/");
                },
            },
        );

    return (
        <SidebarMenuItem>
            <DropdownMenu>
                <DropdownMenuTrigger
                    render={
                        <SidebarMenuButton
                            size="lg"
                            tooltip={name}
                            className="data-popup-open:bg-sidebar-accent group-data-[collapsible=icon]:justify-center"
                        />
                    }
                >
                    <OrganizationPicture
                        organization={{ name, logo: active?.logo }}
                        className="rounded-lg group-data-[collapsible=icon]:size-6"
                    />
                    <span className="grid min-w-0 flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
                        <span className="truncate font-semibold">{name}</span>
                        <span className="truncate text-xs">
                            {active?.slug ?? "Organization"}
                        </span>
                    </span>
                    <FontAwesomeIcon
                        icon={faChevronDown}
                        className="group-data-[collapsible=icon]:hidden! size-4!"
                    />
                </DropdownMenuTrigger>
                <DropdownMenuContent
                    className="w-(--anchor-width) min-w-56"
                    align="start"
                >
                    <DropdownMenuGroup>
                        <DropdownMenuGroupLabel>
                            Organizations
                        </DropdownMenuGroupLabel>
                        {organizations?.map((organization) => (
                            <DropdownMenuItem
                                key={organization.id}
                                onClick={() => switchTo(organization.id)}
                            >
                                <OrganizationPicture
                                    organization={organization}
                                    className="size-5 rounded-sm"
                                />
                                <span className="truncate">
                                    {organization.name}
                                </span>
                                {organization.id === active?.id && (
                                    <FontAwesomeIcon
                                        icon={faCheck}
                                        className="ml-auto"
                                        title="Active"
                                    />
                                )}
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuGroup>
                    {onCreate && (
                        <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onSelect={onCreate}>
                                <FontAwesomeIcon icon={faPlus} />
                                Add organization
                            </DropdownMenuItem>
                        </>
                    )}
                </DropdownMenuContent>
            </DropdownMenu>
        </SidebarMenuItem>
    );
}

export function AppSidebar() {
    const { data: session } = authClient.useSession();
    const { data: appVersion } = useQuery(orpc.getVersion.queryOptions());
    const { data: openIncidents } = useOpenIncidents();

    // The server has no session here, so the first render must not use it either.
    const user = useHydrated() ? session?.user : undefined;
    const isAdmin = user?.role === "admin";
    const canManage = useCanManage();
    const { setOpenMobile } = useSidebar();
    const [openDialog, setOpenDialog] = useState<"organization" | "search">();

    // On phones the sidebar closes first: a dialog inside it would close too.
    const showDialog = (dialog: "organization" | "search") => {
        setOpenMobile(false);
        setOpenDialog(dialog);
    };

    const mainNav: NavItem[] = [
        {
            title: "Overview",
            url: "/",
            icon: faHouse,
            activeIcon: faHouseFill,
            exact: true,
        },
        {
            title: "Monitors",
            url: "/monitors",
            icon: faSignal,
            activeIcon: faSignalFill,
        },
        {
            title: "Incidents",
            url: "/incidents",
            icon: faSiren,
            activeIcon: faSirenFill,
            count: openIncidents?.total,
        },
        {
            title: "Status pages",
            url: "/status-pages",
            icon: faGaugeHigh,
            activeIcon: faGaugeHighFill,
        },
    ];
    const configurationNav: NavItem[] = [
        {
            title: "Settings",
            url: "/settings",
            icon: faGear,
            activeIcon: faGearFill,
        },
    ];
    if (canManage) {
        configurationNav.unshift({
            title: "Notifications",
            url: "/integrations",
            icon: faBell,
            activeIcon: faBellFill,
        });
    }
    if (isAdmin) {
        configurationNav.push({
            title: "Admin",
            url: "/admin",
            icon: faShieldHalved,
            activeIcon: faShieldHalvedFill,
        });
    }

    return (
        <>
            <Sidebar collapsible="icon" variant="inset">
                <SidebarHeader>
                    <SidebarMenu>
                        <OrganizationSwitcher
                            onCreate={
                                isAdmin
                                    ? () => showDialog("organization")
                                    : undefined
                            }
                        />
                        <QuickSearchButton
                            onClick={() => showDialog("search")}
                        />
                    </SidebarMenu>
                </SidebarHeader>
                <SidebarContent className="overflow-x-hidden">
                    <SidebarNav label="Main" items={mainNav} />
                    <SidebarSeparator />
                    <SidebarNav
                        label="Configuration"
                        items={configurationNav}
                    />
                </SidebarContent>
                <SidebarUserFooter>
                    {appVersion && (
                        <div className="flex items-center justify-between border-sidebar-border border-t px-2 pt-3 pb-1 text-muted-foreground text-xs group-data-[collapsible=icon]:hidden">
                            <span className="flex items-center gap-1.5">
                                <Logo className="h-4" />
                                UptimeKit
                            </span>
                            <span>
                                {appVersion.isLatest === false && (
                                    <span className="me-2 text-warning-foreground">
                                        Update available
                                    </span>
                                )}
                                v{appVersion.version}
                            </span>
                        </div>
                    )}
                </SidebarUserFooter>
                <SidebarRail />
            </Sidebar>
            <QuickSearch
                open={openDialog === "search"}
                onOpenChange={(open) =>
                    setOpenDialog(open ? "search" : undefined)
                }
            />
            {isAdmin && (
                <CreateOrganizationDialog
                    open={openDialog === "organization"}
                    setOpen={(open) =>
                        setOpenDialog(open ? "organization" : undefined)
                    }
                />
            )}
        </>
    );
}
