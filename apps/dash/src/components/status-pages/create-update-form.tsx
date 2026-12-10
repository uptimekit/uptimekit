"use client";

import { faXmark } from "@fortawesome/free-solid-svg-icons";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm, useWatch } from "react-hook-form";
import * as z from "zod";
import { GroupedMonitorCombobox } from "@/components/monitors/grouped-monitor-combobox";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogPanel,
    DialogTitle,
} from "@/components/ui/dialog";
import { FontAwesomeIcon } from "@/components/ui/font-awesome-icon";
import {
    Form,
    FormControl,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/lib/toast";
import { client, orpc } from "@/utils/orpc";

const formSchema = z.object({
    title: z.string().min(1, "Title is required"),
    status: z.enum(["investigating", "identified", "monitoring", "resolved"]),
    severity: z.enum(["minor", "major", "critical"]),
    message: z.string().min(1, "Message is required"),
    monitors: z.array(
        z.object({
            id: z.string(),
            status: z.string(),
        }),
    ),
});

type FormValues = z.infer<typeof formSchema>;

const updateStatusOptions = [
    { label: "Investigating", value: "investigating" },
    { label: "Identified", value: "identified" },
    { label: "Monitoring", value: "monitoring" },
    { label: "Resolved", value: "resolved" },
] as const;

const severityOptions = [
    { label: "Minor", value: "minor" },
    { label: "Major", value: "major" },
    { label: "Critical", value: "critical" },
] as const;

interface CreateStatusUpdateFormProps {
    statusPageId: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

interface Monitor {
    id: string;
    name: string;
}

const MONITOR_STATUSES = [
    { label: "Degraded", value: "degraded", color: "text-yellow-500" },
    { label: "Downtime", value: "down", color: "text-red-500" },
    { label: "Resolved", value: "resolved", color: "text-green-500" },
    { label: "Not affected", value: "up", color: "text-gray-500" },
] as const;

function useCreateStatusUpdateFormModel({
    statusPageId,
    open,
    onOpenChange,
}: CreateStatusUpdateFormProps) {
    const queryClient = useQueryClient();
    const form = useForm<FormValues>({
        resolver: zodResolver(formSchema),
        defaultValues: {
            title: "",
            status: "investigating",
            severity: "minor",
            message: "",
            monitors: [],
        },
    });

    const { data: monitorsData } = useQuery(
        orpc.monitors.list.queryOptions({ input: { limit: 100 } }),
    );
    const monitors = monitorsData?.items ?? [];

    const { mutate, isPending } = useMutation({
        mutationFn: (data: FormValues) =>
            client.statusUpdates.create({
                ...data,
                statusPageId,
            }),
        onSuccess: () => {
            toast.success({ title: "Status update posted successfully" });
            queryClient.invalidateQueries({
                queryKey: orpc.statusUpdates.list.key(),
            });
            onOpenChange(false);
            form.reset();
        },
        onError: (error: Error) => {
            toast.error({
                title: `Failed to post status update: ${error.message}`,
            });
        },
    });

    function onSubmit(values: FormValues) {
        mutate(values);
    }

    const watchedMonitors = useWatch({
        control: form.control,
        name: "monitors",
    });
    const selectedMonitors = monitors.filter((m) =>
        watchedMonitors.some((sm) => sm.id === m.id),
    );

    const handleMonitorChange = (newValue: Monitor[]) => {
        const currentMonitors = form.getValues("monitors");
        const newMonitors = newValue.map((m) => {
            const existing = currentMonitors.find((cm) => cm.id === m.id);
            return {
                id: m.id,
                status: existing?.status || "degraded",
            };
        });
        form.setValue("monitors", newMonitors);
    };

    return {
        statusPageId,
        open,
        onOpenChange,
        queryClient,
        form,
        monitorsData,
        monitors,
        mutate,
        isPending,
        onSubmit,
        watchedMonitors,
        selectedMonitors,
        handleMonitorChange,
    };
}

type CreateStatusUpdateFormModel = ReturnType<
    typeof useCreateStatusUpdateFormModel
>;

function CreateStatusUpdateFormContentSection5({
    model,
}: {
    model: CreateStatusUpdateFormModel;
}) {
    const {
        statusPageId,
        open,
        onOpenChange,
        queryClient,
        form,
        monitorsData,
        monitors,
        mutate,
        isPending,
        onSubmit,
        watchedMonitors,
        selectedMonitors,
        handleMonitorChange,
    } = model;
    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between">
                <h3 className="font-medium text-muted-foreground text-sm tracking-wider">
                    Affected services
                </h3>
            </div>

            <FormField
                control={form.control}
                name="monitors"
                render={() => (
                    <FormItem>
                        <FormControl>
                            <GroupedMonitorCombobox
                                ariaLabel="Select monitors"
                                inputClassName="h-8 border-dashed"
                                monitors={monitors}
                                value={selectedMonitors}
                                onValueChange={handleMonitorChange}
                                placeholder="Select specific services..."
                            />
                        </FormControl>
                        <FormMessage />
                    </FormItem>
                )}
            />

            <div className="divide-y rounded-lg border bg-card/50">
                {watchedMonitors.length === 0 ? (
                    <div className="p-8 text-center text-muted-foreground text-sm">
                        No services selected. The incident will be global.
                    </div>
                ) : (
                    watchedMonitors.map((selectedMonitor, index) => {
                        const monitor = monitors?.find(
                            (m) => m.id === selectedMonitor.id,
                        );
                        if (!monitor) return null;

                        return (
                            <div
                                key={monitor.id}
                                className="flex items-center justify-between p-4"
                            >
                                <div className="font-medium text-sm">
                                    {monitor.name}
                                </div>
                                <div className="flex items-center gap-2">
                                    <Select
                                        value={
                                            selectedMonitor.status || "degraded"
                                        }
                                        onValueChange={(val) => {
                                            const current =
                                                form.getValues("monitors");
                                            current[index].status =
                                                val || "degraded";
                                            form.setValue("monitors", [
                                                ...current,
                                            ]);
                                        }}
                                    >
                                        <SelectTrigger className="h-8 w-[140px] text-xs">
                                            <SelectValue>
                                                {
                                                    MONITOR_STATUSES.find(
                                                        (status) =>
                                                            status.value ===
                                                            (selectedMonitor.status ||
                                                                "degraded"),
                                                    )?.label
                                                }
                                            </SelectValue>
                                        </SelectTrigger>
                                        <SelectContent>
                                            {MONITOR_STATUSES.map((status) => (
                                                <SelectItem
                                                    key={status.value}
                                                    value={status.value}
                                                >
                                                    <div className="flex items-center gap-2">
                                                        <div
                                                            className={`h-2 w-2 rounded-full bg-current ${status.color.replace("text-", "bg-")}`}
                                                        />
                                                        {status.label}
                                                    </div>
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-8 w-8 text-muted-foreground hover:text-foreground"
                                        onClick={() => {
                                            const current =
                                                form.getValues("monitors");
                                            form.setValue(
                                                "monitors",
                                                current.filter(
                                                    (m) =>
                                                        m.id !==
                                                        selectedMonitor.id,
                                                ),
                                            );
                                        }}
                                    >
                                        <FontAwesomeIcon
                                            icon={faXmark}
                                            className="h-4 w-4"
                                        />
                                    </Button>
                                </div>
                            </div>
                        );
                    })
                )}
            </div>
        </div>
    );
}

function CreateStatusUpdateFormDialog4({
    model,
}: {
    model: CreateStatusUpdateFormModel;
}) {
    const {
        statusPageId,
        open,
        onOpenChange,
        queryClient,
        form,
        monitorsData,
        monitors,
        mutate,
        isPending,
        onSubmit,
        watchedMonitors,
        selectedMonitors,
        handleMonitorChange,
    } = model;
    return (
        <DialogPanel className="space-y-8">
            {/* Basic Information Section */}
            <div className="space-y-4">
                <h3 className="font-medium text-muted-foreground text-sm tracking-wider">
                    Basic information
                </h3>
                <div className="grid gap-4 rounded-lg border bg-card/50 p-4">
                    <FormField
                        control={form.control}
                        name="title"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel>Title</FormLabel>
                                <FormControl>
                                    <Input
                                        placeholder="Service Outage"
                                        {...field}
                                    />
                                </FormControl>
                                <FormMessage />
                            </FormItem>
                        )}
                    />

                    <div className="grid gap-4">
                        <FormField
                            control={form.control}
                            name="status"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>Status</FormLabel>
                                    <Select
                                        onValueChange={field.onChange}
                                        value={field.value}
                                    >
                                        <FormControl>
                                            <SelectTrigger>
                                                <SelectValue placeholder="Select status">
                                                    {
                                                        updateStatusOptions.find(
                                                            (option) =>
                                                                option.value ===
                                                                field.value,
                                                        )?.label
                                                    }
                                                </SelectValue>
                                            </SelectTrigger>
                                        </FormControl>
                                        <SelectContent>
                                            {updateStatusOptions.map(
                                                ({ label, value }) => (
                                                    <SelectItem
                                                        key={value}
                                                        value={value}
                                                    >
                                                        {label}
                                                    </SelectItem>
                                                ),
                                            )}
                                        </SelectContent>
                                    </Select>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                        <FormField
                            control={form.control}
                            name="severity"
                            render={({ field }) => (
                                <FormItem>
                                    <FormLabel>Severity</FormLabel>
                                    <Select
                                        onValueChange={field.onChange}
                                        value={field.value}
                                    >
                                        <FormControl>
                                            <SelectTrigger>
                                                <SelectValue placeholder="Select severity">
                                                    {
                                                        severityOptions.find(
                                                            (option) =>
                                                                option.value ===
                                                                field.value,
                                                        )?.label
                                                    }
                                                </SelectValue>
                                            </SelectTrigger>
                                        </FormControl>
                                        <SelectContent>
                                            {severityOptions.map(
                                                ({ label, value }) => (
                                                    <SelectItem
                                                        key={value}
                                                        value={value}
                                                    >
                                                        {label}
                                                    </SelectItem>
                                                ),
                                            )}
                                        </SelectContent>
                                    </Select>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                    </div>

                    <FormField
                        control={form.control}
                        name="message"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel>Message</FormLabel>
                                <FormControl>
                                    <Textarea
                                        placeholder="Describe the incident..."
                                        className="min-h-[100px]"
                                        {...field}
                                    />
                                </FormControl>
                                <FormMessage />
                            </FormItem>
                        )}
                    />
                </div>
            </div>

            {/* Affected Services Section */}
            <CreateStatusUpdateFormContentSection5 model={model} />
        </DialogPanel>
    );
}

function CreateStatusUpdateFormDialog3({
    model,
}: {
    model: CreateStatusUpdateFormModel;
}) {
    const {
        statusPageId,
        open,
        onOpenChange,
        queryClient,
        form,
        monitorsData,
        monitors,
        mutate,
        isPending,
        onSubmit,
        watchedMonitors,
        selectedMonitors,
        handleMonitorChange,
    } = model;
    return (
        <form onSubmit={form.handleSubmit(onSubmit)} className="contents">
            <CreateStatusUpdateFormDialog4 model={model} />
            <div className="flex justify-end gap-2 pt-4">
                <Button
                    type="button"
                    variant="outline"
                    onClick={() => onOpenChange(false)}
                >
                    Cancel
                </Button>
                <Button type="submit" disabled={isPending}>
                    {isPending ? "Posting..." : "Post Update"}
                </Button>
            </div>
        </form>
    );
}

function CreateStatusUpdateFormDialog2({
    model,
}: {
    model: CreateStatusUpdateFormModel;
}) {
    const {
        statusPageId,
        open,
        onOpenChange,
        queryClient,
        form,
        monitorsData,
        monitors,
        mutate,
        isPending,
        onSubmit,
        watchedMonitors,
        selectedMonitors,
        handleMonitorChange,
    } = model;
    return (
        <Form {...form}>
            <CreateStatusUpdateFormDialog3 model={model} />
        </Form>
    );
}

function CreateStatusUpdateFormDialog1({
    model,
}: {
    model: CreateStatusUpdateFormModel;
}) {
    const {
        statusPageId,
        open,
        onOpenChange,
        queryClient,
        form,
        monitorsData,
        monitors,
        mutate,
        isPending,
        onSubmit,
        watchedMonitors,
        selectedMonitors,
        handleMonitorChange,
    } = model;
    return (
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[700px]">
            <DialogHeader>
                <DialogTitle>Post Status Update</DialogTitle>
            </DialogHeader>
            <CreateStatusUpdateFormDialog2 model={model} />
        </DialogContent>
    );
}
function CreateStatusUpdateFormView({
    model,
}: {
    model: CreateStatusUpdateFormModel;
}) {
    const {
        statusPageId,
        open,
        onOpenChange,
        queryClient,
        form,
        monitorsData,
        monitors,
        mutate,
        isPending,
        onSubmit,
        watchedMonitors,
        selectedMonitors,
        handleMonitorChange,
    } = model;
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <CreateStatusUpdateFormDialog1 model={model} />
        </Dialog>
    );
}

export function CreateStatusUpdateForm({
    statusPageId,
    open,
    onOpenChange,
}: CreateStatusUpdateFormProps) {
    const model = useCreateStatusUpdateFormModel({
        statusPageId,
        open,
        onOpenChange,
    });
    return <CreateStatusUpdateFormView model={model} />;
}
