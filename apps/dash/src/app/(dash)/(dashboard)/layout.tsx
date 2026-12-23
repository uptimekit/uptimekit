import { cookies } from "next/headers";
import { AppShell } from "@/components/layout/app-shell";
import { AppSidebar } from "@/components/layout/app-sidebar";

export default async function DashboardLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <AppShell
            sidebar={<AppSidebar />}
            defaultOpen={
                (await cookies()).get("sidebar_state")?.value !== "false"
            }
        >
            {children}
        </AppShell>
    );
}
