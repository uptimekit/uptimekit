import type { ReactNode } from "react";
import { StatusPageNav } from "./nav";

export default async function StatusPageLayout({
    children,
    params,
}: {
    children: ReactNode;
    params: Promise<{ statusPageId: string }>;
}) {
    const { statusPageId } = await params;
    return (
        <div className="flex flex-1 flex-col gap-6">
            <StatusPageNav statusPageId={statusPageId} />
            {children}
        </div>
    );
}
