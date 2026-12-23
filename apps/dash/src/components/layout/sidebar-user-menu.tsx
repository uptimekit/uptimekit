"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import {
    faBuilding,
    faGear,
    faRightFromBracket,
    faUpDown,
} from "@/components/icons";
import { NameAvatar } from "@/components/name-avatar";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuGroupLabel,
    DropdownMenuItem,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
    SidebarFooter,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    useSidebar,
} from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { useHydrated } from "@/hooks/use-hydrated";
import { authClient } from "@/lib/auth-client";

const themes = ["system", "light", "dark"];

function UserMenu() {
    const router = useRouter();
    const isMounted = useHydrated();
    const { isMobile } = useSidebar();
    const { theme, setTheme } = useTheme();
    const { data: session, isPending } = authClient.useSession();

    if (!isMounted || isPending) {
        return <Skeleton className="h-12 w-full rounded-lg" />;
    }
    if (!session) return null;

    const { name, email, image } = session.user;

    return (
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
                <Avatar className="rounded-lg group-data-[collapsible=icon]:size-6">
                    <AvatarImage src={image || ""} alt="" />
                    <AvatarFallback className="overflow-hidden rounded-[inherit]">
                        <NameAvatar name={name} />
                    </AvatarFallback>
                </Avatar>
                <span className="grid min-w-0 flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
                    <span className="truncate font-semibold">{name}</span>
                    <span className="truncate text-xs">{email}</span>
                </span>
                <FontAwesomeIcon
                    icon={faUpDown}
                    className="group-data-[collapsible=icon]:hidden! size-4!"
                />
            </DropdownMenuTrigger>
            <DropdownMenuContent
                className="w-(--anchor-width) min-w-56"
                side={isMobile ? "top" : "right"}
                align="end"
            >
                <DropdownMenuItem render={<Link href="/settings" />}>
                    <FontAwesomeIcon icon={faGear} />
                    Settings
                </DropdownMenuItem>
                <DropdownMenuItem render={<Link href="/organization" />}>
                    <FontAwesomeIcon icon={faBuilding} />
                    Organization
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                    <DropdownMenuGroupLabel>Theme</DropdownMenuGroupLabel>
                    <DropdownMenuRadioGroup
                        value={theme}
                        onValueChange={setTheme}
                    >
                        {themes.map((value) => (
                            <DropdownMenuRadioItem
                                key={value}
                                value={value}
                                className="capitalize"
                            >
                                {value}
                            </DropdownMenuRadioItem>
                        ))}
                    </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                    variant="destructive"
                    onClick={() =>
                        authClient.signOut({
                            fetchOptions: {
                                onSuccess: () => router.push("/"),
                            },
                        })
                    }
                >
                    <FontAwesomeIcon icon={faRightFromBracket} />
                    Log out
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export function SidebarUserFooter({
    children,
}: {
    children?: React.ReactNode;
}) {
    return (
        <SidebarFooter>
            <SidebarMenu>
                <SidebarMenuItem>
                    <UserMenu />
                </SidebarMenuItem>
            </SidebarMenu>
            {children}
        </SidebarFooter>
    );
}
