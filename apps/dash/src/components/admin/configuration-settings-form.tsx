"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useRef, useState } from "react";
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
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/lib/toast";
import { client, orpc } from "@/utils/orpc";

interface ConfigFormData {
    instanceName: string;
    dataRetentionDays: string;
}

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

    const instanceName =
        data?.items.find((item) => item.key === "instance_name")?.value || "";
    const dataRetentionDays =
        data?.items.find((item) => item.key === "data_retention_days")?.value ||
        "30";

    const formRef = useRef<HTMLFormElement>(null);
    const [isDirty, setIsDirty] = useState(false);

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
            ]);

            return nextValues;
        },
        onSuccess: async () => {
            await queryClient.invalidateQueries({
                queryKey: orpc.configuration.list.key(),
            });
            setIsDirty(false);
            toast.success({ title: "Settings saved successfully" });
        },
        onError: (error: Error) => {
            toast.error({ title: error.message });
        },
    });

    const handleChange = (event: FormEvent<HTMLFormElement>) => {
        const formData = new FormData(event.currentTarget);
        setIsDirty(
            getFormString(formData, "instanceName") !== instanceName ||
                getFormString(formData, "dataRetentionDays") !==
                    dataRetentionDays,
        );
    };

    const onSubmit = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);

        saveMutation.mutate({
            instanceName: getFormString(formData, "instanceName"),
            dataRetentionDays: getFormString(formData, "dataRetentionDays"),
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
                    <SaveBar
                        visible={isDirty}
                        isPending={saveMutation.isPending}
                        onSave={() => formRef.current?.requestSubmit()}
                        onDiscard={() => {
                            formRef.current?.reset();
                            setIsDirty(false);
                        }}
                    />
                </form>
            </CardContent>
        </Card>
    );
}
