"use client";

import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { cn } from "@/status-page/lib/utils";
import type { SubscribeDialogProps } from "./subscribe-dialog";
import {
    type SubscribeVariant,
    subscribeVariantStyles,
} from "./subscribe-styles";

interface SubscribeFormProps {
    statusPageId: string;
    slug?: string;
    className?: string;
    variant?: SubscribeVariant;
    allowEmailSubscriptions?: boolean;
}

const loadSubscribeDialog = () => import("./subscribe-dialog");

// The dialog's base-ui Dialog and Tabs (~18 kB gzipped) are only needed once a
// visitor asks to subscribe, so they stay out of every status page's initial JS.
const SubscribeDialog = dynamic<SubscribeDialogProps>(loadSubscribeDialog, {
    ssr: false,
});

export function SubscribeForm({
    statusPageId,
    slug,
    className,
    variant = "default",
    allowEmailSubscriptions = true,
}: SubscribeFormProps) {
    const [open, setOpen] = useState(false);
    const [hasOpened, setHasOpened] = useState(false);
    const triggerRef = useRef<HTMLButtonElement>(null);

    const openDialog = () => {
        setHasOpened(true);
        setOpen(true);
    };

    return (
        <>
            <button
                ref={triggerRef}
                type="button"
                aria-haspopup="dialog"
                aria-expanded={open}
                className={cn(
                    subscribeVariantStyles[variant].trigger,
                    className,
                )}
                onClick={openDialog}
                // Start fetching on intent so the first click rarely waits.
                onPointerEnter={loadSubscribeDialog}
                onFocus={loadSubscribeDialog}
            >
                Subscribe to updates
            </button>
            {hasOpened ? (
                <SubscribeDialog
                    statusPageId={statusPageId}
                    slug={slug}
                    variant={variant}
                    allowEmailSubscriptions={allowEmailSubscriptions}
                    open={open}
                    onOpenChange={setOpen}
                    triggerRef={triggerRef}
                />
            ) : null}
        </>
    );
}
