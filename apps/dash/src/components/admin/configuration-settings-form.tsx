"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useRef, useState } from "react";
import { sileo } from "sileo";
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SaveBar } from "@/components/ui/save-bar";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { client, orpc } from "@/utils/orpc";

interface ConfigFormData {
    instanceName: string;
    dataRetentionDays: string;
    workerOfflineNotificationChannelId: string;
}

const NO_CHANNEL_VALUE = "none";

const DATA_RETENTION_MIN_DAYS = 1;
const DATA_RETENTION_MAX_DAYS = 365;

function normalizeConfigFormData(values: ConfigFormData): ConfigFormData {
    const instanceName = values.instanceName.trim();
    const dataRetentionDaysInput = values.dataRetentionDays.trim();
    const dataRetentionDays = Number(dataRetentionDaysInput);

    if (!instanceName) {
        throw new Error("Instance name is required.");
    }

    if (
        !Number.isInteger(dataRetentionDays) ||
        dataRetentionDays < DATA_RETENTION_MIN_DAYS ||
        dataRetentionDays > DATA_RETENTION_MAX_DAYS
    ) {
        throw new Error(
            `Data retention must be between ${DATA_RETENTION_MIN_DAYS} and ${DATA_RETENTION_MAX_DAYS} days.`,
        );
    }

    return {
        instanceName,
        dataRetentionDays: String(dataRetentionDays),
        workerOfflineNotificationChannelId:
            values.workerOfflineNotificationChannelId === NO_CHANNEL_VALUE
                ? ""
                : values.workerOfflineNotificationChannelId,
    };
}

function getFormString(formData: FormData, key: keyof ConfigFormData) {
    const value = formData.get(key);
    return typeof value === "string" ? value : "";
}

export function ConfigurationSettingsForm() {
    const queryClient = useQueryClient();

    // Fetch all configuration values
    const { data, isLoading } = useQuery(
        orpc.configuration.list.queryOptions(),
    );
    const { data: channelsData } = useQuery(
        orpc.configuration.listNotificationChannels.queryOptions(),
    );

    const instanceName =
        data?.items.find((item) => item.key === "instance_name")?.value || "";
    const dataRetentionDays =
        data?.items.find((item) => item.key === "data_retention_days")?.value ||
        "30";
    const savedChannelId =
        data?.items.find(
            (item) => item.key === "worker_offline_notification_channel_id",
        )?.value || NO_CHANNEL_VALUE;

    const formRef = useRef<HTMLFormElement>(null);
    const [isDirty, setIsDirty] = useState(false);
    const [channelOverride, setChannelOverride] = useState<string | null>(null);
    const selectedChannelId = channelOverride ?? savedChannelId;

    const channelItems = [
        { label: "None (Admin email only)", value: NO_CHANNEL_VALUE },
        ...(channelsData?.items.map((channel) => ({
            label: `${channel.name} (${channel.type}) — ${channel.organizationName}`,
            value: channel.id,
        })) ?? []),
    ];

    // Save mutation
    const saveMutation = useMutation({
        mutationFn: async (values: ConfigFormData) => {
            const nextValues = normalizeConfigFormData(values);

            await Promise.all([
                client.configuration.set({
                    key: "instance_name",
                    value: nextValues.instanceName,
                }),
                client.configuration.set({
                    key: "data_retention_days",
                    value: nextValues.dataRetentionDays,
                }),
                client.configuration.set({
                    key: "worker_offline_notification_channel_id",
                    value: nextValues.workerOfflineNotificationChannelId,
                }),
            ]);

            return nextValues;
        },
        onSuccess: async () => {
            await queryClient.invalidateQueries({
                queryKey: orpc.configuration.list.key(),
            });
            setChannelOverride(null);
            setIsDirty(false);
            sileo.success({ title: "Settings saved successfully" });
        },
        onError: (error: Error) => {
            sileo.error({ title: error.message });
        },
    });

    const handleChange = (event: FormEvent<HTMLFormElement>) => {
        const formData = new FormData(event.currentTarget);
        setIsDirty(
            getFormString(formData, "instanceName") !== instanceName ||
                getFormString(formData, "dataRetentionDays") !==
                    dataRetentionDays ||
                selectedChannelId !== savedChannelId,
        );
    };

    const onSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);

        saveMutation.mutate({
            instanceName: getFormString(formData, "instanceName"),
            dataRetentionDays: getFormString(formData, "dataRetentionDays"),
            workerOfflineNotificationChannelId: selectedChannelId,
        });
    };

    if (isLoading) {
        return (
            <Card className="w-full max-w-3xl">
                <CardHeader>
                    <CardTitle>General Settings</CardTitle>
                    <CardDescription>
                        Instance-wide configuration.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-24" />
                </CardContent>
            </Card>
        );
    }

    return (
        <Card className="w-full max-w-3xl">
            <CardHeader>
                <CardTitle>General Settings</CardTitle>
                <CardDescription>Instance-wide configuration.</CardDescription>
            </CardHeader>
            <CardContent>
                <form
                    key={`${instanceName}:${dataRetentionDays}`}
                    ref={formRef}
                    onSubmit={onSubmit}
                    onChange={handleChange}
                    className="space-y-4"
                >
                    <div className="space-y-2">
                        <Label htmlFor="instance-name">Instance Name</Label>
                        <Input
                            id="instance-name"
                            name="instanceName"
                            nativeInput
                            defaultValue={instanceName}
                            placeholder="UptimeKit Self-Hosted"
                            required
                        />
                        <p className="text-muted-foreground text-sm">
                            The name displayed in the dashboard and status
                            pages.
                        </p>
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="data-retention">
                            Data Retention (days)
                        </Label>
                        <Input
                            id="data-retention"
                            min={DATA_RETENTION_MIN_DAYS}
                            max={DATA_RETENTION_MAX_DAYS}
                            name="dataRetentionDays"
                            nativeInput
                            defaultValue={dataRetentionDays}
                            placeholder="30"
                            required
                            step={1}
                            type="number"
                        />
                        <p className="text-muted-foreground text-sm">
                            How long to keep monitoring data before automatic
                            cleanup.
                        </p>
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="worker-offline-channel">
                            Worker Offline Notification Channel
                        </Label>
                        <Select
                            aria-label="Worker Offline Notification Channel"
                            items={channelItems}
                            value={selectedChannelId}
                            onValueChange={(value) => {
                                const nextValue = value ?? NO_CHANNEL_VALUE;
                                setChannelOverride(nextValue);
                                const formData = formRef.current
                                    ? new FormData(formRef.current)
                                    : null;
                                setIsDirty(
                                    nextValue !== savedChannelId ||
                                        (formData !== null &&
                                            (getFormString(
                                                formData,
                                                "instanceName",
                                            ) !== instanceName ||
                                                getFormString(
                                                    formData,
                                                    "dataRetentionDays",
                                                ) !== dataRetentionDays)),
                                );
                            }}
                        >
                            <SelectTrigger id="worker-offline-channel">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {channelItems.map(({ label, value }) => (
                                    <SelectItem key={value} value={value}>
                                        {label}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <p className="text-muted-foreground text-sm">
                            Optional notification channel to alert when a worker
                            stays offline for more than 15 minutes.
                        </p>
                    </div>
                    <SaveBar
                        visible={isDirty}
                        isPending={saveMutation.isPending}
                        onSave={() => formRef.current?.requestSubmit()}
                        onDiscard={() => {
                            formRef.current?.reset();
                            setChannelOverride(null);
                            setIsDirty(false);
                        }}
                    />
                </form>
            </CardContent>
        </Card>
    );
}
