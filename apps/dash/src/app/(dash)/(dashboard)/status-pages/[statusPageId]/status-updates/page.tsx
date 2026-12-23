"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { sileo } from "sileo";
import { faEllipsis, faMessage, faPlus } from "@/components/icons";
import { LocalizedDateTime } from "@/components/localized-date-time";
import {
    EmptyList,
    getReportStatusLook,
    StatusBadge,
} from "@/components/status";
import { CreateStatusUpdateForm } from "@/components/status-pages/create-update-form";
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
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Frame, FrameHeader } from "@/components/ui/frame";
import {
    onRowClick,
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TablePlaceholder,
    TableRow,
} from "@/components/ui/table";
import { client, orpc } from "@/utils/orpc";

export default function StatusUpdatesPage() {
    const params = useParams();
    const router = useRouter();
    const statusPageId = params.statusPageId as string;
    const [createOpen, setCreateOpen] = useState(false);
    const queryClient = useQueryClient();
    const [deleteReportId, setDeleteReportId] = useState<string | null>(null);

    const { data: updates, isLoading } = useQuery(
        orpc.statusUpdates.list.queryOptions({
            input: { statusPageId },
        }),
    );

    const { mutate: deleteReport, isPending: isDeleting } = useMutation({
        mutationFn: (reportId: string) =>
            client.statusUpdates.deleteReport({
                statusPageId,
                reportId,
            }),
        onSuccess: () => {
            sileo.success({ title: "Status update deleted successfully" });
            queryClient.invalidateQueries({
                queryKey: orpc.statusUpdates.list.key(),
            });
        },
        onError: (error: Error) => {
            sileo.error({
                title: `Failed to delete status update: ${error.message}`,
            });
        },
    });

    return (
        <>
            <div className="space-y-6">
                <CreateStatusUpdateForm
                    statusPageId={statusPageId}
                    open={createOpen}
                    onOpenChange={setCreateOpen}
                />

                <Frame>
                    <FrameHeader>
                        Status updates
                        <Button
                            size="sm"
                            className="ml-auto"
                            onClick={() => setCreateOpen(true)}
                        >
                            <FontAwesomeIcon icon={faPlus} />
                            Post update
                        </Button>
                    </FrameHeader>
                    <Table variant="card">
                        <TableHeader>
                            <TableRow>
                                <TableHead>Title</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead className="text-right">
                                    Updates
                                </TableHead>
                                <TableHead>Posted</TableHead>
                                <TableHead>
                                    <span className="sr-only">Actions</span>
                                </TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {isLoading || !updates?.length ? (
                                <TablePlaceholder
                                    colSpan={5}
                                    isLoading={isLoading}
                                >
                                    <EmptyList
                                        icon={faMessage}
                                        title="No updates yet"
                                        description="Tell your visitors what is going on."
                                    >
                                        <Button
                                            onClick={() => setCreateOpen(true)}
                                        >
                                            Post update
                                        </Button>
                                    </EmptyList>
                                </TablePlaceholder>
                            ) : (
                                updates.map((report) => (
                                    <TableRow
                                        key={report.id}
                                        className="cursor-pointer"
                                        onClick={onRowClick(() =>
                                            router.push(
                                                `/status-pages/${statusPageId}/status-updates/${report.id}`,
                                            ),
                                        )}
                                    >
                                        <TableCell className="min-w-56 font-medium">
                                            <Link
                                                href={`/status-pages/${statusPageId}/status-updates/${report.id}`}
                                            >
                                                {report.title}
                                            </Link>
                                        </TableCell>
                                        <TableCell>
                                            <StatusBadge
                                                look={getReportStatusLook(
                                                    report.status,
                                                )}
                                            />
                                        </TableCell>
                                        <TableCell className="text-right tabular-nums">
                                            {report.updates.length}
                                        </TableCell>
                                        <TableCell className="text-muted-foreground">
                                            <LocalizedDateTime
                                                value={report.createdAt}
                                                format="date"
                                            />
                                        </TableCell>
                                        <TableCell className="w-px">
                                            <DropdownMenu>
                                                <DropdownMenuTrigger
                                                    render={
                                                        <Button
                                                            variant="ghost"
                                                            size="icon-sm"
                                                            className="text-muted-foreground"
                                                        />
                                                    }
                                                >
                                                    <FontAwesomeIcon
                                                        icon={faEllipsis}
                                                    />
                                                    <span className="sr-only">
                                                        Actions for{" "}
                                                        {report.title}
                                                    </span>
                                                </DropdownMenuTrigger>
                                                <DropdownMenuContent align="end">
                                                    <DropdownMenuItem
                                                        render={
                                                            <Link
                                                                href={`/status-pages/${statusPageId}/status-updates/${report.id}`}
                                                            />
                                                        }
                                                    >
                                                        Manage
                                                    </DropdownMenuItem>
                                                    <DropdownMenuItem
                                                        variant="destructive"
                                                        onClick={() =>
                                                            setDeleteReportId(
                                                                report.id,
                                                            )
                                                        }
                                                        disabled={isDeleting}
                                                    >
                                                        Delete
                                                    </DropdownMenuItem>
                                                </DropdownMenuContent>
                                            </DropdownMenu>
                                        </TableCell>
                                    </TableRow>
                                ))
                            )}
                        </TableBody>
                    </Table>
                </Frame>
            </div>

            <AlertDialog
                open={!!deleteReportId}
                onOpenChange={(open) => !open && setDeleteReportId(null)}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            Delete status update?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            Are you sure you want to delete this status update?
                            This will delete all updates and cannot be undone.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <Button
                            type="button"
                            onClick={() => {
                                if (deleteReportId) {
                                    deleteReport(deleteReportId);
                                    setDeleteReportId(null);
                                }
                            }}
                            variant="destructive"
                        >
                            Delete
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
