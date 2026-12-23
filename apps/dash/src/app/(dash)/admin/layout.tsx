import { auth } from "@uptimekit/auth";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { AdminSidebar } from "@/components/layout/admin-sidebar";
import { AppShell } from "@/components/layout/app-shell";

// Disable prerendering - this layout needs auth at runtime
export const dynamic = "force-dynamic";

export default async function AdminLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    const session = await auth.api.getSession({
        headers: await headers(),
    });

    if (!session || session.user.role !== "admin") {
        notFound();
    }

    return (
        <AppShell
            sidebar={<AdminSidebar />}
            defaultOpen={
                (await cookies()).get("sidebar_state")?.value !== "false"
            }
        >
            {children}
        </AppShell>
    );
}
