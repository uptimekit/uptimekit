"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getWorkerAvailabilityStatus } from "@uptimekit/api/lib/worker-status";
import { formatDistanceToNow } from "date-fns";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { sileo } from "sileo";
import { CreateWorkerDialog } from "@/components/admin/create-worker-dialog";
import {
    faCircleCheck,
    faCircleQuestion,
    faCircleXmark,
    faEllipsis,
    faMagnifyingGlass,
    faServer,
} from "@/components/icons";
import { EmptyList, StatusBadge } from "@/components/status";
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
import { DataPagination } from "@/components/ui/data-pagination";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Frame, FrameHeader } from "@/components/ui/frame";
import { ListHeader } from "@/components/ui/list-header";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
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
import { getRegionInfo, isFontAwesomeRegionFlag } from "@/lib/regions";
import { orpc } from "@/utils/orpc";

const workerStatusOptions = [
    { label: "All Statuses", value: "all" },
    { label: "Online", value: "online" },
    { label: "Offline", value: "offline" },
    { label: "Unknown", value: "unknown" },
] as const;

const workerStatuses = {
    online: { label: "Online", tone: "success", icon: faCircleCheck },
    offline: { label: "Offline", tone: "error", icon: faCircleXmark },
    unknown: { label: "Unknown", tone: "secondary", icon: faCircleQuestion },
} as const;

function useWorkersTableModel() {
    const [searchQuery, setSearchQuery] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState<
        "all" | "online" | "offline" | "unknown"
    >("all");
    const [page, setPage] = useState(1);
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [workerToDelete, setWorkerToDelete] = useState<{
        id: string;
        name: string;
    } | null>(null);
    const [currentTime, setCurrentTime] = useState(() => new Date());
    const pageSize = 10;
    const queryClient = useQueryClient();

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchQuery);
            setPage(1);
        }, 500);
        return () => clearTimeout(timer);
    }, [searchQuery]);

    useEffect(() => {
        const timer = window.setInterval(() => {
            setCurrentTime(new Date());
        }, 60 * 1000);

        return () => window.clearInterval(timer);
    }, []);

    const listQuery = useQuery({
        ...orpc.workers.list.queryOptions({
            input: {
                q: debouncedSearch || undefined,
                status: statusFilter,
                limit: pageSize,
                offset: (page - 1) * pageSize,
            },
        }),
        refetchInterval: 60 * 1000,
    });
    const { data, isLoading } = listQuery;

    const deleteMutation = useMutation({
        ...orpc.workers.delete.mutationOptions(),
        onSuccess: () => {
            sileo.success({ title: "Worker deleted successfully" });
            queryClient.invalidateQueries({
                queryKey: orpc.workers.list.key(),
            });
            setDeleteDialogOpen(false);
            setWorkerToDelete(null);
        },
        onError: (error: Error) => {
            sileo.error({ title: error.message || "Failed to delete worker" });
        },
    });

    const handleDeleteClick = (workerId: string, workerName: string) => {
        setWorkerToDelete({ id: workerId, name: workerName });
        setDeleteDialogOpen(true);
    };

    const confirmDelete = () => {
        if (workerToDelete) {
            deleteMutation.mutate({ id: workerToDelete.id });
        }
    };

    const workers = data?.items || [];
    const total = data?.total || 0;
    const totalPages = Math.ceil(total / pageSize);

    return {
        searchQuery,
        setSearchQuery,
        debouncedSearch,
        setDebouncedSearch,
        statusFilter,
        setStatusFilter,
        page,
        setPage,
        deleteDialogOpen,
        setDeleteDialogOpen,
        workerToDelete,
        setWorkerToDelete,
        currentTime,
        setCurrentTime,
        pageSize,
        queryClient,
        data,
        isLoading,
        listQuery,
        deleteMutation,
        handleDeleteClick,
        confirmDelete,
        workers,
        total,
        totalPages,
    };
}

type WorkersTableModel = ReturnType<typeof useWorkersTableModel>;

function WorkersDataTable({ model }: { model: WorkersTableModel }) {
    const router = useRouter();
    const {
        searchQuery,
        statusFilter,
        currentTime,
        isLoading,
        listQuery,
        handleDeleteClick,
        workers,
    } = model;
    return (
        <Table variant="card">
            <TableHeader>
                <TableRow>
                    <TableHead>Worker</TableHead>
                    <TableHead>Region</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Last seen</TableHead>
                    <TableHead>
                        <span className="sr-only">Actions</span>
                    </TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {isLoading || workers.length === 0 ? (
                    <TablePlaceholder colSpan={5} query={listQuery}>
                        {searchQuery || statusFilter !== "all" ? (
                            <EmptyList
                                icon={faMagnifyingGlass}
                                title="No workers found"
                                description="Try another search or fewer filters."
                            />
                        ) : (
                            <EmptyList
                                icon={faServer}
                                title="No workers yet"
                                description="Workers run the checks. Add at least one."
                            >
                                <CreateWorkerDialog />
                            </EmptyList>
                        )}
                    </TablePlaceholder>
                ) : (
                    workers.map((worker) => {
                        const { label, Flag } = getRegionInfo(worker.location);
                        const status = getWorkerAvailabilityStatus({
                            active: worker.active,
                            lastHeartbeat: worker.lastHeartbeat,
                            now: currentTime,
                        });

                        return (
                            <TableRow
                                key={worker.id}
                                className="cursor-pointer"
                                onClick={onRowClick(() =>
                                    router.push(`/admin/workers/${worker.id}`),
                                )}
                            >
                                <TableCell className="min-w-48">
                                    <div className="leading-5">
                                        <Link
                                            href={`/admin/workers/${worker.id}`}
                                            className="font-medium"
                                        >
                                            {worker.name}
                                        </Link>
                                        <div className="text-muted-foreground text-xs">
                                            {worker.version}
                                        </div>
                                    </div>
                                </TableCell>
                                <TableCell>
                                    <span className="flex items-center gap-2">
                                        {isFontAwesomeRegionFlag(Flag) ? (
                                            <FontAwesomeIcon
                                                icon={Flag}
                                                className="size-3.5 shrink-0"
                                            />
                                        ) : (
                                            <Flag className="size-3.5 shrink-0 rounded-sm" />
                                        )}
                                        {label}
                                    </span>
                                </TableCell>
                                <TableCell>
                                    <StatusBadge
                                        look={workerStatuses[status]}
                                    />
                                </TableCell>
                                <TableCell className="text-muted-foreground">
                                    {worker.lastHeartbeat
                                        ? formatDistanceToNow(
                                              new Date(worker.lastHeartbeat),
                                              { addSuffix: true },
                                          )
                                        : "Never"}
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
                                                className="h-4 w-4"
                                            />
                                            <span className="sr-only">
                                                Actions for {worker.name}
                                            </span>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent align="end">
                                            <DropdownMenuItem
                                                render={
                                                    <Link
                                                        href={`/admin/workers/${worker.id}`}
                                                    />
                                                }
                                            >
                                                Edit worker
                                            </DropdownMenuItem>
                                            <DropdownMenuItem
                                                className="text-red-500"
                                                variant="destructive"
                                                onClick={() =>
                                                    handleDeleteClick(
                                                        worker.id,
                                                        worker.name,
                                                    )
                                                }
                                            >
                                                Delete
                                            </DropdownMenuItem>
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                </TableCell>
                            </TableRow>
                        );
                    })
                )}
            </TableBody>
        </Table>
    );
}

function WorkersListSection({ model }: { model: WorkersTableModel }) {
    const { page, setPage, totalPages } = model;
    return (
        <Frame>
            <FrameHeader>All workers</FrameHeader>
            <WorkersDataTable model={model} />

            {totalPages > 1 && (
                <DataPagination
                    page={page}
                    totalPages={totalPages}
                    setPage={setPage}
                />
            )}
        </Frame>
    );
}

function WorkersTableView({ model }: { model: WorkersTableModel }) {
    const {
        searchQuery,
        setSearchQuery,
        statusFilter,
        setStatusFilter,
        setPage,
        deleteDialogOpen,
        setDeleteDialogOpen,
        workerToDelete,
        confirmDelete,
    } = model;
    return (
        <div className="space-y-5">
            <ListHeader
                title="Workers"
                search={searchQuery}
                onSearchChange={setSearchQuery}
            >
                <Select
                    value={statusFilter}
                    onValueChange={(val) => {
                        setStatusFilter(val as any);
                        setPage(1);
                    }}
                >
                    <SelectTrigger className="w-[150px]">
                        <SelectValue placeholder="Status">
                            {
                                workerStatusOptions.find(
                                    (option) => option.value === statusFilter,
                                )?.label
                            }
                        </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                        {workerStatusOptions.map(({ label, value }) => (
                            <SelectItem key={value} value={value}>
                                {label}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                <CreateWorkerDialog />
            </ListHeader>

            <WorkersListSection model={model} />

            <AlertDialog
                open={deleteDialogOpen}
                onOpenChange={setDeleteDialogOpen}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This will permanently delete the worker{" "}
                            <span className="font-semibold">
                                {workerToDelete?.name}
                            </span>{" "}
                            and its associated API keys. This action cannot be
                            undone.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <Button
                            type="button"
                            variant="destructive"
                            onClick={confirmDelete}
                        >
                            Delete Worker
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}

export function WorkersTable() {
    const model = useWorkersTableModel();
    return <WorkersTableView model={model} />;
}
