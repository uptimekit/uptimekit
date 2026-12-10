"use client";

import {
    faArrowLeft,
    faCircleCheck,
    faPencil,
    faTriangleExclamation,
} from "@fortawesome/free-solid-svg-icons";
import { useQuery } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { LocalizedDateTime } from "@/components/localized-date-time";
import { AddUpdateForm } from "@/components/status-pages/add-update-form";
import { EditUpdateForm } from "@/components/status-pages/edit-update-form";
import {
    getStatusUpdateColor,
    getStatusUpdateSeverityIcon,
} from "@/components/status-pages/status-update-helpers";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogPanel,
    DialogTitle,
} from "@/components/ui/dialog";
import { FontAwesomeIcon } from "@/components/ui/font-awesome-icon";
import { orpc } from "@/utils/orpc";

export default function IncidentDetailsPage() {
    const params = useParams();
    const router = useRouter();
    const statusPageId = params.statusPageId as string;
    const reportId = params.reportId as string;

    const [editingUpdate, setEditingUpdate] = useState<{
        id: string;
        message: string;
        status: string;
    } | null>(null);

    const { data: report, isLoading } = useQuery(
        orpc.statusUpdates.get.queryOptions({
            input: { statusPageId, reportId },
        }),
    );

    if (isLoading) {
        return (
            <div className="p-8 text-center text-muted-foreground">
                Loading...
            </div>
        );
    }

    if (!report) {
        return (
            <div className="p-8 text-center text-destructive">
                Report not found
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <div className="flex items-center gap-4">
                <Button
                    variant="ghost"
                    size="icon"
                    onClick={() =>
                        router.push(
                            `/status-pages/${statusPageId}/status-updates`,
                        )
                    }
                >
                    <FontAwesomeIcon icon={faArrowLeft} className="h-4 w-4" />
                </Button>
                <div>
                    <h2 className="flex items-center gap-2 font-medium text-xl">
                        {getStatusUpdateSeverityIcon(
                            report.severity,
                            report.status,
                            "h-5 w-5",
                        )}
                        {report.title}
                    </h2>
                    <p className="text-muted-foreground text-sm">
                        Started on{" "}
                        <LocalizedDateTime value={report.createdAt} />
                    </p>
                </div>
                <Badge variant="outline" className="ml-auto capitalize">
                    {report.status}
                </Badge>
            </div>

            <div className="grid gap-6 md:grid-cols-[1fr_300px] lg:grid-cols-[1fr_350px]">
                <div className="space-y-6">
                    <AddUpdateForm
                        statusPageId={statusPageId}
                        reportId={reportId}
                        currentStatus={report.status}
                        initialMonitors={report.affectedMonitors.map((m) => ({
                            id: m.monitorId,
                            status: m.status || "degraded",
                        }))}
                        onSuccess={() => {
                            // Optional: scroll to top or show toast (handled in form)
                        }}
                    />
                </div>

                <div className="space-y-6">
                    <h3 className="font-medium text-lg">Timeline</h3>
                    <div className="relative ml-3 space-y-8 border-l-2 pl-6">
                        {report.updates.map((update, index) => (
                            <div key={update.id} className="group relative">
                                {/* Mask the timeline line for the last item */}
                                {index === report.updates.length - 1 && (
                                    <div
                                        className="absolute top-3.5 -left-[27px] h-full w-2 bg-background"
                                        aria-hidden="true"
                                    />
                                )}
                                <div
                                    className={`absolute top-1.5 -left-[31px] h-3 w-3 rounded-full ring-4 ${getStatusUpdateColor(update.status)}`}
                                />
                                <div className="mb-2 flex flex-col gap-1">
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-2">
                                            <Badge
                                                variant="secondary"
                                                className="text-xs uppercase"
                                            >
                                                {update.status}
                                            </Badge>
                                            <span className="text-muted-foreground text-xs">
                                                <LocalizedDateTime
                                                    value={update.createdAt}
                                                />
                                            </span>
                                        </div>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            className="h-6 w-6 opacity-0 transition-opacity group-hover:opacity-100"
                                            onClick={() =>
                                                setEditingUpdate({
                                                    id: update.id,
                                                    message: update.message,
                                                    status: update.status,
                                                })
                                            }
                                        >
                                            <FontAwesomeIcon
                                                icon={faPencil}
                                                className="h-3 w-3 text-muted-foreground"
                                            />
                                        </Button>
                                    </div>
                                </div>
                                <div className="prose prose-sm dark:prose-invert max-w-none text-sm">
                                    <p className="whitespace-pre-wrap leading-relaxed">
                                        {update.message}
                                    </p>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            <Dialog
                open={!!editingUpdate}
                onOpenChange={(open) => !open && setEditingUpdate(null)}
            >
                <DialogContent className="max-w-xl">
                    <DialogHeader>
                        <DialogTitle>Edit Update</DialogTitle>
                    </DialogHeader>
                    <DialogPanel>
                        {editingUpdate && (
                            <EditUpdateForm
                                statusPageId={statusPageId}
                                updateId={editingUpdate.id}
                                reportId={reportId}
                                initialValues={{
                                    message: editingUpdate.message,
                                    status: editingUpdate.status,
                                    monitors: report.affectedMonitors.map(
                                        (m) => ({
                                            id: m.monitorId,
                                            status: m.status || "degraded",
                                        }),
                                    ),
                                }}
                                onSuccess={() => setEditingUpdate(null)}
                                onCancel={() => setEditingUpdate(null)}
                            />
                        )}
                    </DialogPanel>
                </DialogContent>
            </Dialog>
        </div>
    );
}
