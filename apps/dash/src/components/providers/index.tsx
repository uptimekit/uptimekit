"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { ToastProvider } from "@/components/ui/toast";
import { getQueryClient } from "@/utils/query-client";
import { StatusPageDomainProvider } from "./status-page-domain-provider";
import { ThemeProvider } from "./theme-provider";

export default function Providers({
    children,
    statusPageDomain,
}: {
    children: React.ReactNode;
    statusPageDomain: string;
}) {
    return (
        <StatusPageDomainProvider domain={statusPageDomain}>
            <ThemeProvider
                attribute="class"
                defaultTheme="system"
                enableSystem
                disableTransitionOnChange
            >
                <NuqsAdapter>
                    <ToastProvider position="top-center">
                        <QueryClientProvider client={getQueryClient()}>
                            {children}
                        </QueryClientProvider>
                    </ToastProvider>
                </NuqsAdapter>
            </ThemeProvider>
        </StatusPageDomainProvider>
    );
}
