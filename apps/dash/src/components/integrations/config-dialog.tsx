/** biome-ignore-all lint/suspicious/noExplicitAny: configs arent 100% typed */
"use client";

import type { IntegrationDefinition } from "@uptimekit/api/pkg/integrations/registry";
import { useState } from "react";
import { z } from "zod";
import { AlertManagerConfig } from "@/components/integrations/alertmanager-config";
import { NtfyConfig } from "@/components/integrations/ntfy-config";
import { SmtpConfig } from "@/components/integrations/smtp-config";
import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
    Dialog,
    DialogClose,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogPanel,
    DialogPopup,
    DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/lib/toast";

interface ConfigDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    integration: IntegrationDefinition;
    initialConfig?: any;
    configId?: string;
    initialName?: string;
    initialActive?: boolean;
    initialIsDefault?: boolean;
    initialEnabledEvents?: string[] | null;
    onSave: (values: {
        name: string;
        config: any;
        active: boolean;
        isDefault: boolean;
        enabledEvents: string[];
        applyToExistingMonitors: boolean;
    }) => Promise<void>;
    onDelete?: () => Promise<void>;
    onTest?: () => Promise<void>;
}

function EventSelection({
    events,
    enabledEvents,
    onToggle,
}: {
    events: string[];
    enabledEvents: string[];
    onToggle: (event: string, enabled: boolean) => void;
}) {
    const enabledEventSet = new Set(enabledEvents);

    return (
        <div className="grid gap-2 rounded-lg bg-muted/50 p-4">
            <div>
                <p className="font-medium text-sm">Events</p>
                <p className="text-muted-foreground text-sm">
                    Choose which events this channel receives.
                </p>
            </div>
            {events.map((event) => (
                <div key={event} className="flex items-center gap-3 text-sm">
                    <Checkbox
                        id={`notification-event-${event}`}
                        checked={enabledEventSet.has(event)}
                        onCheckedChange={(checked) =>
                            onToggle(event, checked === true)
                        }
                    />
                    <Label
                        htmlFor={`notification-event-${event}`}
                        className="capitalize"
                    >
                        {event.replaceAll(".", " ").replaceAll("_", " ")}
                    </Label>
                </div>
            ))}
        </div>
    );
}

export function ConfigDialog({
    open,
    onOpenChange,
    integration,
    initialConfig,
    configId,
    initialName,
    initialActive = true,
    initialIsDefault = false,
    initialEnabledEvents,
    onSave,
    onDelete,
    onTest,
}: ConfigDialogProps) {
    const [name, setName] = useState(initialName || integration.name);
    const [config, setConfig] = useState<Record<string, any>>(
        initialConfig || {},
    );
    const [active, setActive] = useState(initialActive);
    const [isDefault, setIsDefault] = useState(initialIsDefault);
    const configurableEvents = integration.events.filter(
        (event) => event !== "integration.test",
    );
    const [enabledEvents, setEnabledEvents] = useState(
        initialEnabledEvents ?? configurableEvents,
    );
    const [applyToExistingMonitors, setApplyToExistingMonitors] =
        useState(false);
    const [saving, setSaving] = useState(false);
    const [testing, setTesting] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

    // Basic schema parsing for MVP (assumes object with string fields)
    // In a real robust system, use something like 'auto-form'
    const shape = (integration.configSchema as any).shape;
    const fields = Object.keys(shape || {});

    const isImportIntegration = integration.type === "import";

    const handleSave = async () => {
        if (!name.trim()) {
            toast.error({ title: "Notification name is required" });
            return;
        }

        try {
            // Validate client-side
            integration.configSchema.parse(config);
        } catch (e) {
            if (e instanceof z.ZodError) {
                const zodError = e as z.ZodError<any>;
                toast.error({
                    title: `Validation failed: ${zodError.issues[0].message}`,
                });
                return;
            }
        }

        setSaving(true);
        try {
            await onSave({
                name: name.trim(),
                config,
                active,
                isDefault,
                enabledEvents,
                applyToExistingMonitors,
            });
            onOpenChange(false);
            toast.success({ title: "Notification saved" });
        } catch (error: any) {
            toast.error({
                title: error.message || "Failed to save notification",
            });
            console.error(error);
        }
        setSaving(false);
    };

    const handleTest = async () => {
        if (!onTest) return;

        setTesting(true);
        try {
            await onTest();
            toast.success({
                title: "Test event sent successfully! Check your integration endpoint.",
            });
        } catch (error: any) {
            toast.error({
                title: error.message || "Failed to send test event",
            });
            console.error(error);
        }
        setTesting(false);
    };

    const handleDelete = async () => {
        if (!onDelete) return;

        setDeleting(true);
        try {
            await onDelete();
            setDeleteDialogOpen(false);
            onOpenChange(false);
            toast.success({ title: "Notification removed" });
        } catch (error: any) {
            toast.error({
                title: error.message || "Failed to remove notification",
            });
            console.error(error);
        }
        setDeleting(false);
    };

    return (
        <>
            <Dialog open={open} onOpenChange={onOpenChange}>
                <DialogPopup className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
                    <DialogHeader>
                        <DialogTitle>Configure {integration.name}</DialogTitle>
                        <DialogDescription>
                            {integration.description}
                        </DialogDescription>
                    </DialogHeader>

                    <DialogPanel className="grid gap-4">
                        {integration.id === "alertmanager" ? (
                            <AlertManagerConfig
                                config={config}
                                configId={configId}
                                onChange={setConfig}
                            />
                        ) : integration.id === "smtp" ? (
                            <SmtpConfig config={config} onChange={setConfig} />
                        ) : integration.id === "ntfy" ? (
                            <NtfyConfig config={config} onChange={setConfig} />
                        ) : (
                            fields.map((field) => {
                                // Detect type if possible, default to text
                                const isSecret =
                                    field.toLowerCase().includes("secret") ||
                                    field.toLowerCase().includes("token") ||
                                    field.toLowerCase().includes("password");

                                return (
                                    <div
                                        key={field}
                                        className="grid w-full items-center gap-1.5"
                                    >
                                        <Label
                                            htmlFor={field}
                                            className="capitalize"
                                        >
                                            {field}
                                        </Label>
                                        <Input
                                            id={field}
                                            type={
                                                isSecret ? "password" : "text"
                                            }
                                            value={config[field] || ""}
                                            onChange={(e) =>
                                                setConfig({
                                                    ...config,
                                                    [field]: e.target.value,
                                                })
                                            }
                                            placeholder={`Enter ${field}...`}
                                        />
                                    </div>
                                );
                            })
                        )}

                        {!isImportIntegration &&
                            configurableEvents.length > 0 && (
                                <EventSelection
                                    events={configurableEvents}
                                    enabledEvents={enabledEvents}
                                    onToggle={(event, enabled) =>
                                        setEnabledEvents((current) =>
                                            enabled
                                                ? [...current, event]
                                                : current.filter(
                                                      (item) => item !== event,
                                                  ),
                                        )
                                    }
                                />
                            )}

                        <div className="grid w-full items-center gap-1.5">
                            <Label htmlFor="notification-name">Name</Label>
                            <Input
                                id="notification-name"
                                value={name}
                                onChange={(event) =>
                                    setName(event.target.value)
                                }
                                placeholder={integration.name}
                            />
                        </div>

                        <div className="flex items-center justify-between gap-4 rounded-lg bg-muted/50 p-4">
                            <div className="flex flex-col gap-1">
                                <Label htmlFor="notification-active">
                                    Active
                                </Label>
                                <p className="text-muted-foreground text-sm">
                                    Inactive notifications stay assigned but do
                                    not send events.
                                </p>
                            </div>
                            <Switch
                                id="notification-active"
                                checked={active}
                                onCheckedChange={setActive}
                            />
                        </div>

                        <div className="flex items-center justify-between gap-4 rounded-lg bg-muted/50 p-4">
                            <div className="flex flex-col gap-1">
                                <Label htmlFor="notification-default">
                                    Default
                                </Label>
                                <p className="text-muted-foreground text-sm">
                                    Automatically select this notification for
                                    new monitors.
                                </p>
                            </div>
                            <Switch
                                id="notification-default"
                                checked={isDefault}
                                onCheckedChange={setIsDefault}
                            />
                        </div>

                        <div className="flex items-start gap-3 rounded-lg bg-muted/50 p-4">
                            <Checkbox
                                id="notification-apply-existing"
                                checked={applyToExistingMonitors}
                                onCheckedChange={(checked) =>
                                    setApplyToExistingMonitors(checked === true)
                                }
                            />
                            <div className="flex flex-col gap-1">
                                <Label htmlFor="notification-apply-existing">
                                    Apply to existing monitors
                                </Label>
                                <p className="text-muted-foreground text-sm">
                                    Add this notification to all current
                                    monitors without removing other assignments.
                                </p>
                            </div>
                        </div>
                    </DialogPanel>

                    <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
                        <div className="flex gap-2">
                            {configId && onDelete && (
                                <Button
                                    variant="destructive"
                                    onClick={() => setDeleteDialogOpen(true)}
                                    disabled={deleting || saving || testing}
                                >
                                    Remove
                                </Button>
                            )}
                        </div>
                        <div className="flex gap-2">
                            {configId && onTest && !isImportIntegration && (
                                <Button
                                    variant="outline"
                                    onClick={handleTest}
                                    disabled={testing || saving || deleting}
                                >
                                    {testing ? "Testing..." : "Test"}
                                </Button>
                            )}
                            <DialogClose render={<Button variant="ghost" />}>
                                Cancel
                            </DialogClose>
                            <Button
                                onClick={handleSave}
                                disabled={saving || testing || deleting}
                            >
                                {saving ? "Saving..." : "Save Changes"}
                            </Button>
                        </div>
                    </DialogFooter>
                </DialogPopup>
            </Dialog>

            <AlertDialog
                open={deleteDialogOpen}
                onOpenChange={setDeleteDialogOpen}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Remove notification</AlertDialogTitle>
                        <AlertDialogDescription>
                            Are you sure you want to remove this notification?
                            This action cannot be undone.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={deleting}>
                            Cancel
                        </AlertDialogCancel>
                        <Button
                            type="button"
                            variant="destructive"
                            onClick={handleDelete}
                            disabled={deleting}
                        >
                            {deleting ? "Removing..." : "Remove"}
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
