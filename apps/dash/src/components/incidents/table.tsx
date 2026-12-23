"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryStates } from "nuqs";
import { useEffect, useState } from "react";
import { sileo } from "sileo";
import {
    faCheck,
    faCircleCheck,
    faEllipsis,
    faExclamation,
    faEye,
    faFilter,
    faHandshake,
    faMagnifyingGlass,
    faNetworkWired,
    faPlus,
    faSpinner,
    faTrash,
    faWrench,
    faXmark,
} from "@/components/icons";
import {
    EmptyList,
    getIncidentStatusLook,
    IncidentWell,
    isIncidentOver,
    SeverityBadge,
    StatusBadge,
} from "@/components/status";
import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DataPagination } from "@/components/ui/data-pagination";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogPanel,
    DialogTitle,
} from "@/components/ui/dialog";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Frame, FrameHeader } from "@/components/ui/frame";
import { ListHeader } from "@/components/ui/list-header";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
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
import { cn } from "@/lib/utils";
import { client, orpc } from "@/utils/orpc";
import {
    getIncidentsListInput,
    incidentListSearchParams,
    PAGE_SIZE_OPTIONS,
} from "./list-query";

type BulkIncidentAction = "acknowledge" | "resolve" | "delete";

interface BulkIncidentActionFailure {
    id: string;
    message: string;
}

interface BulkIncidentActionResult {
    succeededIds: string[];
    failedIds: string[];
    failedIncidents: BulkIncidentActionFailure[];
}

function formatIncidentCount(count: number) {
    return `${count} incident${count === 1 ? "" : "s"}`;
}

function getErrorMessage(error: unknown) {
    return error instanceof Error ? error.message : String(error);
}

function getBulkActionFailureMessage(
    failedIncidents: BulkIncidentActionFailure[],
) {
    return failedIncidents
        .map(({ id, message }) => `${id} (${message})`)
        .join(", ");
}

function getBulkActionResult(
    ids: string[],
    results: PromiseSettledResult<string>[],
): BulkIncidentActionResult {
    return results.reduce<BulkIncidentActionResult>(
        (result, settledResult, index) => {
            if (settledResult.status === "fulfilled") {
                result.succeededIds.push(settledResult.value);
                return result;
            }

            result.failedIds.push(ids[index]);
            result.failedIncidents.push({
                id: ids[index],
                message: getErrorMessage(settledResult.reason),
            });

            return result;
        },
        { succeededIds: [], failedIds: [], failedIncidents: [] },
    );
}

function getBulkActionSuccessTitle(action: BulkIncidentAction, count: number) {
    const incidentCount = formatIncidentCount(count);

    switch (action) {
        case "acknowledge":
            return `${incidentCount} acknowledged`;
        case "resolve":
            return `${incidentCount} resolved`;
        case "delete":
            return `${incidentCount} deleted`;
    }
}

function getBulkActionErrorTitle(action: BulkIncidentAction, message: string) {
    switch (action) {
        case "acknowledge":
            return `Failed to acknowledge incidents: ${message}`;
        case "resolve":
            return `Failed to resolve incidents: ${message}`;
        case "delete":
            return `Failed to delete incidents: ${message}`;
    }
}

function useIncidentsTableModel() {
    const router = useRouter();
    const [filtersOpen, setFiltersOpen] = useState(false);
    const [filters, setFilters] = useQueryStates(incidentListSearchParams);
    const {
        search,
        status: statusFilter,
        severity: severityFilter,
        type: typeFilter,
        monitorId: monitorFilter,
        statusPageId: statusPageFilter,
        page: pageParam,
        pageSize: pageSizeParam,
    } = filters;
    const page = Math.max(pageParam, 1);
    const [selectedIncidentIds, setSelectedIncidentIds] = useState<Set<string>>(
        () => new Set(),
    );
    const [previousSelectionScope, setPreviousSelectionScope] = useState("");
    const [mergeOpen, setMergeOpen] = useState(false);
    const [mergePrimaryIncidentId, setMergePrimaryIncidentId] = useState<
        string | null
    >(null);
    const [bulkDeleteIds, setBulkDeleteIds] = useState<string[]>([]);
    const [incidentToDelete, setIncidentToDelete] = useState<{
        id: string;
        title: string;
    } | null>(null);
    const pageSize = Number(pageSizeParam);
    const [searchInput, setSearchInput] = useState(search);
    const [previousSearch, setPreviousSearch] = useState(search);
    const [debouncedSearch, setDebouncedSearch] = useState(search);
    if (search !== previousSearch) {
        setPreviousSearch(search);
        setSearchInput(search);
    }

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchInput);
            if (searchInput !== search) {
                void setFilters({
                    search: searchInput || null,
                    page: 1,
                });
            }
        }, 500);
        return () => clearTimeout(timer);
    }, [searchInput, setFilters, search]);

    const listQuery = useQuery(
        orpc.incidents.list.queryOptions({
            input: getIncidentsListInput({
                ...filters,
                page,
                search: debouncedSearch,
            }),
        }),
    );
    const { data, isLoading } = listQuery;
    const { data: monitorsData } = useQuery({
        ...orpc.monitors.list.queryOptions({ input: { limit: 100 } }),
        enabled: filtersOpen || monitorFilter !== null,
    });
    const { data: statusPagesData } = useQuery({
        ...orpc.statusPages.list.queryOptions({ input: { limit: 100 } }),
        enabled: filtersOpen || statusPageFilter !== null,
    });

    const incidents = data?.items;
    const monitors = monitorsData?.items ?? [];
    const statusPages = statusPagesData?.items ?? [];
    const total = data?.total || 0;
    const totalPages = Math.ceil(total / pageSize);
    const currentPageIncidentIds =
        incidents?.map((incident) => incident.id) ?? [];
    const selectionScope = [
        debouncedSearch,
        statusFilter,
        severityFilter,
        typeFilter,
        monitorFilter,
        statusPageFilter,
        page,
        pageSize,
        currentPageIncidentIds.join(","),
    ].join(":");
    if (selectionScope !== previousSelectionScope) {
        setPreviousSelectionScope(selectionScope);
        setSelectedIncidentIds(new Set());
    }
    const selectedIds = Array.from(selectedIncidentIds);
    const selectedIncidents =
        incidents?.filter((incident) => selectedIncidentIds.has(incident.id)) ??
        [];
    const { selectedOpenIds, selectedUnacknowledgedOpenIds } =
        selectedIncidents.reduce(
            (result, incident) => {
                if (!incident.endedAt) {
                    result.selectedOpenIds.push(incident.id);
                    if (!isIncidentOver(incident) && !incident.acknowledgedAt) {
                        result.selectedUnacknowledgedOpenIds.push(incident.id);
                    }
                }
                return result;
            },
            {
                selectedOpenIds: [] as string[],
                selectedUnacknowledgedOpenIds: [] as string[],
            },
        );
    const selectedCount = selectedIds.length;
    const visibleStart =
        total === 0 ? 0 : Math.min((page - 1) * pageSize + 1, total);
    const visibleEnd = total === 0 ? 0 : Math.min(page * pageSize, total);
    const allCurrentPageSelected =
        currentPageIncidentIds.length > 0 &&
        currentPageIncidentIds.every((id) => selectedIncidentIds.has(id));
    const someCurrentPageSelected =
        currentPageIncidentIds.length > 0 &&
        currentPageIncidentIds.some((id) => selectedIncidentIds.has(id));

    const queryClient = useQueryClient();

    const { mutate: deleteIncident, isPending: isDeleting } = useMutation({
        mutationFn: (id: string) => client.incidents.delete({ id }),
        onSuccess: (_data, id) => {
            sileo.success({ title: "Incident deleted" });
            queryClient.invalidateQueries({
                queryKey: orpc.incidents.list.key(),
            });
            setSelectedIncidentIds((previous) => {
                const next = new Set(previous);
                next.delete(id);
                return next;
            });
            setIncidentToDelete(null);
        },
        onError: (err) => {
            sileo.error({ title: `Failed to delete incident: ${err.message}` });
            setIncidentToDelete(null);
        },
    });

    const bulkIncidentAction = useMutation({
        mutationFn: async ({
            action,
            ids,
        }: {
            action: BulkIncidentAction;
            ids: string[];
        }) => {
            if (action === "acknowledge") {
                const results = await Promise.allSettled(
                    ids.map(async (id) => {
                        await client.incidents.acknowledge({ id });
                        return id;
                    }),
                );

                return getBulkActionResult(ids, results);
            }

            if (action === "resolve") {
                const results = await Promise.allSettled(
                    ids.map(async (id) => {
                        await client.incidents.resolve({ id });
                        return id;
                    }),
                );

                return getBulkActionResult(ids, results);
            }

            const results = await Promise.allSettled(
                ids.map(async (id) => {
                    await client.incidents.delete({ id });
                    return id;
                }),
            );

            return getBulkActionResult(ids, results);
        },
        onError: (err, { action, ids }) => {
            sileo.error({
                title: getBulkActionErrorTitle(
                    action,
                    getBulkActionFailureMessage(
                        ids.map((id) => ({
                            id,
                            message: getErrorMessage(err),
                        })),
                    ),
                ),
            });
        },
        onSettled: (data, _error, { action }) => {
            if (data) {
                const succeededIdSet = new Set(data.succeededIds);

                if (data.succeededIds.length > 0) {
                    sileo.success({
                        title: getBulkActionSuccessTitle(
                            action,
                            data.succeededIds.length,
                        ),
                    });
                    setSelectedIncidentIds((previous) => {
                        const next = new Set(previous);

                        for (const id of succeededIdSet) {
                            next.delete(id);
                        }

                        return next;
                    });
                    setBulkDeleteIds((previous) =>
                        previous.filter((id) => !succeededIdSet.has(id)),
                    );
                }

                if (data.failedIds.length > 0) {
                    sileo.error({
                        title: getBulkActionErrorTitle(
                            action,
                            getBulkActionFailureMessage(data.failedIncidents),
                        ),
                    });
                }
            }

            queryClient.invalidateQueries({
                queryKey: orpc.incidents.list.key(),
            });
        },
    });

    const mergeIncidents = useMutation({
        mutationFn: (input: {
            targetIncidentId: string;
            sourceIncidentIds: string[];
        }) => client.incidents.merge(input),
        onSuccess: (_data, input) => {
            sileo.success({
                title: `${formatIncidentCount(input.sourceIncidentIds.length)} merged`,
            });
            queryClient.invalidateQueries({
                queryKey: orpc.incidents.list.key(),
            });
            setSelectedIncidentIds(new Set());
            setMergePrimaryIncidentId(null);
            setMergeOpen(false);
        },
        onError: (err) => {
            sileo.error({ title: `Failed to merge incidents: ${err.message}` });
        },
    });

    useEffect(() => {
        if (totalPages > 0 && page > totalPages) {
            void setFilters({ page: totalPages });
        }
    }, [page, setFilters, totalPages]);

    const clearSelection = () => {
        setSelectedIncidentIds(new Set());
    };

    const toggleIncidentSelection = (id: string, checked: boolean) => {
        setSelectedIncidentIds((previous) => {
            const next = new Set(previous);

            if (checked) {
                next.add(id);
            } else {
                next.delete(id);
            }

            return next;
        });
    };

    const toggleCurrentPageSelection = (checked: boolean) => {
        setSelectedIncidentIds(
            checked ? new Set(currentPageIncidentIds) : new Set(),
        );
    };

    const runBulkAction = (action: BulkIncidentAction, ids: string[]) => {
        if (ids.length === 0) {
            return;
        }

        bulkIncidentAction.mutate({ action, ids });
    };

    const openMergeDialog = () => {
        if (selectedIncidents.length < 2) {
            return;
        }

        setMergePrimaryIncidentId(
            selectedIncidents.find((incident) => !incident.endedAt)?.id ??
                selectedIncidents[0].id,
        );
        setMergeOpen(true);
    };

    const runMergeAction = () => {
        if (!mergePrimaryIncidentId) {
            return;
        }

        const sourceIncidentIds = selectedIds.filter(
            (id) => id !== mergePrimaryIncidentId,
        );

        if (sourceIncidentIds.length === 0) {
            return;
        }

        mergeIncidents.mutate({
            targetIncidentId: mergePrimaryIncidentId,
            sourceIncidentIds,
        });
    };

    const clearFilters = () => {
        setSearchInput("");
        void setFilters({
            search: null,
            status: null,
            severity: null,
            type: null,
            monitorId: null,
            statusPageId: null,
            page: 1,
        });
        clearSelection();
    };

    const activeFilterCount = [
        statusFilter !== null,
        severityFilter !== null,
        typeFilter !== null,
        monitorFilter !== null,
        statusPageFilter !== null,
    ].filter(Boolean).length;

    return {
        router,
        filtersOpen,
        setFiltersOpen,
        filters,
        setFilters,
        search,
        statusFilter,
        severityFilter,
        typeFilter,
        monitorFilter,
        statusPageFilter,
        pageParam,
        pageSizeParam,
        page,
        selectedIncidentIds,
        setSelectedIncidentIds,
        previousSelectionScope,
        setPreviousSelectionScope,
        mergeOpen,
        setMergeOpen,
        mergePrimaryIncidentId,
        setMergePrimaryIncidentId,
        bulkDeleteIds,
        setBulkDeleteIds,
        incidentToDelete,
        setIncidentToDelete,
        pageSize,
        searchInput,
        setSearchInput,
        previousSearch,
        setPreviousSearch,
        debouncedSearch,
        setDebouncedSearch,
        data,
        isLoading,
        listQuery,
        monitorsData,
        statusPagesData,
        incidents,
        monitors,
        statusPages,
        total,
        totalPages,
        currentPageIncidentIds,
        selectionScope,
        selectedIds,
        selectedIncidents,
        selectedOpenIds,
        selectedUnacknowledgedOpenIds,
        selectedCount,
        visibleStart,
        visibleEnd,
        allCurrentPageSelected,
        someCurrentPageSelected,
        queryClient,
        deleteIncident,
        isDeleting,
        bulkIncidentAction,
        mergeIncidents,
        clearSelection,
        toggleIncidentSelection,
        toggleCurrentPageSelection,
        runBulkAction,
        openMergeDialog,
        runMergeAction,
        clearFilters,
        activeFilterCount,
    };
}

type IncidentsTableModel = ReturnType<typeof useIncidentsTableModel>;

function IncidentsTableDialog1({ model }: { model: IncidentsTableModel }) {
    const {
        mergeOpen,
        setMergeOpen,
        mergePrimaryIncidentId,
        setMergePrimaryIncidentId,
        selectedIncidents,
        mergeIncidents,
        runMergeAction,
    } = model;
    return (
        <Dialog
            open={mergeOpen}
            onOpenChange={(open) => {
                if (!mergeIncidents.isPending) {
                    setMergeOpen(open);
                }
            }}
        >
            <DialogContent className="sm:max-w-[560px]">
                <DialogHeader>
                    <DialogTitle>Merge incidents</DialogTitle>
                    <DialogDescription>
                        Choose the incident that should remain. The other
                        selected incidents will be folded into it.
                    </DialogDescription>
                </DialogHeader>
                <DialogPanel className="space-y-3">
                    <RadioGroup
                        value={mergePrimaryIncidentId ?? ""}
                        onValueChange={setMergePrimaryIncidentId}
                    >
                        {selectedIncidents.map((incident) => (
                            <label
                                key={incident.id}
                                htmlFor={`merge-primary-${incident.id}`}
                                className={cn(
                                    "flex cursor-pointer items-start gap-3 rounded-lg border bg-popover p-3 transition-colors hover:bg-accent/50",
                                    mergePrimaryIncidentId === incident.id &&
                                        "border-primary bg-primary/5",
                                )}
                            >
                                <RadioGroupItem
                                    id={`merge-primary-${incident.id}`}
                                    value={incident.id}
                                    className="mt-1"
                                />
                                <div className="min-w-0 flex-1 space-y-1">
                                    <div className="truncate font-medium text-sm">
                                        {incident.title}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
                                        <span>
                                            Started{" "}
                                            {formatDistanceToNow(
                                                new Date(incident.startedAt),
                                                {
                                                    addSuffix: true,
                                                },
                                            )}
                                        </span>
                                        <Badge
                                            variant="outline"
                                            className="h-5 capitalize"
                                        >
                                            {incident.status}
                                        </Badge>
                                        <Badge
                                            variant="outline"
                                            className="h-5 capitalize"
                                        >
                                            {incident.severity}
                                        </Badge>
                                    </div>
                                </div>
                            </label>
                        ))}
                    </RadioGroup>
                </DialogPanel>
                <DialogFooter>
                    <Button
                        variant="ghost"
                        onClick={() => setMergeOpen(false)}
                        disabled={mergeIncidents.isPending}
                    >
                        Cancel
                    </Button>
                    <Button
                        onClick={runMergeAction}
                        disabled={
                            !mergePrimaryIncidentId || mergeIncidents.isPending
                        }
                    >
                        {mergeIncidents.isPending ? (
                            <>
                                <FontAwesomeIcon
                                    icon={faSpinner}
                                    className="mr-2 h-4 w-4 animate-spin"
                                />
                                Merging...
                            </>
                        ) : (
                            "Merge incidents"
                        )}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

function IncidentsTableFiltersSection6({
    model,
}: {
    model: IncidentsTableModel;
}) {
    const { setFilters, severityFilter } = model;
    return (
        <DropdownMenuItem
            onClick={() => {
                void setFilters({
                    severity: "maintenance",
                    page: 1,
                });
            }}
            className="flex justify-between"
        >
            Maintenance
            {severityFilter === "maintenance" && (
                <FontAwesomeIcon icon={faWrench} className="h-4 w-4" />
            )}
        </DropdownMenuItem>
    );
}

function IncidentsTableFiltersSection7({
    model,
}: {
    model: IncidentsTableModel;
}) {
    const { setFilters, severityFilter } = model;
    return (
        <DropdownMenuItem
            onClick={() => {
                void setFilters({
                    severity: "critical",
                    page: 1,
                });
            }}
            className="flex justify-between"
        >
            Critical
            {severityFilter === "critical" && (
                <FontAwesomeIcon icon={faExclamation} className="h-4 w-4" />
            )}
        </DropdownMenuItem>
    );
}

function IncidentsTableFiltersSection8({
    model,
}: {
    model: IncidentsTableModel;
}) {
    const { setFilters, monitorFilter, monitors } = model;
    return (
        <>
            {monitors.map((monitor) => (
                <DropdownMenuItem
                    key={monitor.id}
                    onClick={() => {
                        void setFilters({
                            monitorId: monitor.id,
                            page: 1,
                        });
                    }}
                    className="flex justify-between gap-2"
                >
                    <span className="truncate">{monitor.name}</span>
                    {monitorFilter === monitor.id && (
                        <FontAwesomeIcon icon={faCheck} className="h-4 w-4" />
                    )}
                </DropdownMenuItem>
            ))}
        </>
    );
}

function IncidentsTableFiltersSection9({
    model,
}: {
    model: IncidentsTableModel;
}) {
    const { setFilters, statusPageFilter } = model;
    return (
        <DropdownMenuItem
            onClick={() => {
                void setFilters({
                    statusPageId: null,
                    page: 1,
                });
            }}
            className="flex justify-between"
        >
            All Status Pages
            {statusPageFilter === null && (
                <FontAwesomeIcon icon={faCheck} className="h-4 w-4" />
            )}
        </DropdownMenuItem>
    );
}

function IncidentsTableFiltersSection10({
    model,
}: {
    model: IncidentsTableModel;
}) {
    const { setFilters, statusPageFilter, statusPages } = model;
    return (
        <>
            {statusPages.map((statusPage) => (
                <DropdownMenuItem
                    key={statusPage.id}
                    onClick={() => {
                        void setFilters({
                            statusPageId: statusPage.id,
                            page: 1,
                        });
                    }}
                    className="flex justify-between gap-2"
                >
                    <span className="truncate">{statusPage.name}</span>
                    {statusPageFilter === statusPage.id && (
                        <FontAwesomeIcon icon={faCheck} className="h-4 w-4" />
                    )}
                </DropdownMenuItem>
            ))}
        </>
    );
}

function IncidentsTableFiltersSection11({
    model,
}: {
    model: IncidentsTableModel;
}) {
    const { setFilters, pageSizeParam, pageSize } = model;
    return (
        <div className="px-2">
            <Select
                value={pageSizeParam}
                onValueChange={(value) => {
                    void setFilters({
                        pageSize: value as (typeof PAGE_SIZE_OPTIONS)[number],
                        page: 1,
                    });
                }}
            >
                <SelectTrigger
                    className="h-8 w-full"
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                >
                    <SelectValue placeholder="Page size">
                        {pageSize} per page
                    </SelectValue>
                </SelectTrigger>
                <SelectContent>
                    {PAGE_SIZE_OPTIONS.map((size) => (
                        <SelectItem key={size} value={size}>
                            {size} per page
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    );
}

function IncidentsTableFiltersSection5({
    model,
}: {
    model: IncidentsTableModel;
}) {
    const {
        setFilters,
        statusFilter,
        severityFilter,
        typeFilter,
        monitorFilter,
        clearFilters,
        activeFilterCount,
    } = model;
    return (
        <DropdownMenuContent align="end" className="w-56 p-2">
            <div className="mb-2 px-2 font-semibold text-muted-foreground text-xs uppercase">
                Status
            </div>
            <DropdownMenuItem
                onClick={() => {
                    void setFilters({ status: null, page: 1 });
                }}
                className="flex justify-between"
            >
                All Statuses
                {statusFilter === null && (
                    <FontAwesomeIcon icon={faCheck} className="h-4 w-4" />
                )}
            </DropdownMenuItem>
            <DropdownMenuItem
                onClick={() => {
                    void setFilters({
                        status: "open",
                        page: 1,
                    });
                }}
                className="flex justify-between"
            >
                Open
                {statusFilter === "open" && (
                    <FontAwesomeIcon icon={faCheck} className="h-4 w-4" />
                )}
            </DropdownMenuItem>
            <DropdownMenuItem
                onClick={() => {
                    void setFilters({
                        status: "resolved",
                        page: 1,
                    });
                }}
                className="flex justify-between"
            >
                Resolved
                {statusFilter === "resolved" && (
                    <FontAwesomeIcon icon={faCheck} className="h-4 w-4" />
                )}
            </DropdownMenuItem>
            <IncidentsTableFiltersSection6 model={model} />

            <div className="my-2 h-px bg-muted" />

            <div className="mb-2 px-2 font-semibold text-muted-foreground text-xs uppercase">
                Severity
            </div>
            <DropdownMenuItem
                onClick={() => {
                    void setFilters({
                        severity: null,
                        page: 1,
                    });
                }}
                className="flex justify-between"
            >
                All Severities
                {!severityFilter && (
                    <FontAwesomeIcon icon={faCheck} className="h-4 w-4" />
                )}
            </DropdownMenuItem>
            <DropdownMenuItem
                onClick={() => {
                    void setFilters({
                        severity: "not-maintenance",
                        page: 1,
                    });
                }}
                className="flex justify-between"
            >
                All except maintenance
                {severityFilter === "not-maintenance" && (
                    <FontAwesomeIcon icon={faCheck} className="h-4 w-4" />
                )}
            </DropdownMenuItem>
            <DropdownMenuItem
                onClick={() => {
                    void setFilters({
                        severity: "minor",
                        page: 1,
                    });
                }}
                className="flex justify-between"
            >
                Minor
                {severityFilter === "minor" && (
                    <FontAwesomeIcon icon={faCheck} className="h-4 w-4" />
                )}
            </DropdownMenuItem>
            <DropdownMenuItem
                onClick={() => {
                    void setFilters({
                        severity: "major",
                        page: 1,
                    });
                }}
                className="flex justify-between"
            >
                Major
                {severityFilter === "major" && (
                    <FontAwesomeIcon icon={faCheck} className="h-4 w-4" />
                )}
            </DropdownMenuItem>
            <IncidentsTableFiltersSection7 model={model} />

            <div className="my-2 h-px bg-muted" />

            <div className="mb-2 px-2 font-semibold text-muted-foreground text-xs uppercase">
                Type
            </div>
            <DropdownMenuItem
                onClick={() => {
                    void setFilters({ type: null, page: 1 });
                }}
                className="flex justify-between"
            >
                All Types
                {!typeFilter && (
                    <FontAwesomeIcon icon={faCheck} className="h-4 w-4" />
                )}
            </DropdownMenuItem>
            <DropdownMenuItem
                onClick={() => {
                    void setFilters({
                        type: "manual",
                        page: 1,
                    });
                }}
                className="flex justify-between"
            >
                Manual
                {typeFilter === "manual" && (
                    <FontAwesomeIcon icon={faCheck} className="h-4 w-4" />
                )}
            </DropdownMenuItem>
            <DropdownMenuItem
                onClick={() => {
                    void setFilters({
                        type: "automatic",
                        page: 1,
                    });
                }}
                className="flex justify-between"
            >
                Automatic
                {typeFilter === "automatic" && (
                    <FontAwesomeIcon icon={faCheck} className="h-4 w-4" />
                )}
            </DropdownMenuItem>

            <div className="my-2 h-px bg-muted" />

            <div className="mb-2 px-2 font-semibold text-muted-foreground text-xs uppercase">
                Affected Monitor
            </div>
            <DropdownMenuItem
                onClick={() => {
                    void setFilters({
                        monitorId: null,
                        page: 1,
                    });
                }}
                className="flex justify-between"
            >
                All Monitors
                {monitorFilter === null && (
                    <FontAwesomeIcon icon={faCheck} className="h-4 w-4" />
                )}
            </DropdownMenuItem>
            <IncidentsTableFiltersSection8 model={model} />

            <div className="my-2 h-px bg-muted" />

            <div className="mb-2 px-2 font-semibold text-muted-foreground text-xs uppercase">
                Status Page
            </div>
            <IncidentsTableFiltersSection9 model={model} />
            <IncidentsTableFiltersSection10 model={model} />

            <div className="my-2 h-px bg-muted" />

            <div className="mb-2 px-2 font-semibold text-muted-foreground text-xs uppercase">
                Page Size
            </div>
            {/** biome-ignore lint/a11y/noStaticElementInteractions: keep Select interactions inside the filter menu */}
            {/** biome-ignore lint/a11y/useKeyWithClickEvents: Select handles keyboard interaction */}
            <IncidentsTableFiltersSection11 model={model} />

            {activeFilterCount > 0 && (
                <>
                    <div className="my-2 h-px bg-muted" />
                    <DropdownMenuItem
                        onClick={clearFilters}
                        className="justify-center text-red-500 hover:text-red-600"
                    >
                        Clear filters
                    </DropdownMenuItem>
                </>
            )}
        </DropdownMenuContent>
    );
}

function IncidentsTableFiltersSection4({
    model,
}: {
    model: IncidentsTableModel;
}) {
    const { filtersOpen, setFiltersOpen, activeFilterCount } = model;
    return (
        <DropdownMenu
            modal={false}
            open={filtersOpen}
            onOpenChange={setFiltersOpen}
        >
            <DropdownMenuTrigger
                render={
                    <Button
                        variant="outline"
                        size="icon"
                        className="relative"
                    />
                }
            >
                <FontAwesomeIcon icon={faFilter} className="h-4 w-4" />
                {activeFilterCount > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-3 w-3 items-center justify-center rounded-full bg-primary text-[8px] text-primary-foreground">
                        {activeFilterCount}
                    </span>
                )}
            </DropdownMenuTrigger>
            <IncidentsTableFiltersSection5 model={model} />
        </DropdownMenu>
    );
}

function IncidentTableRow({
    model,
    incident,
    isSelected,
}: {
    model: IncidentsTableModel;
    incident: NonNullable<IncidentsTableModel["incidents"]>[number];
    isSelected: boolean;
}) {
    const {
        setIncidentToDelete,
        router,
        bulkIncidentAction,
        toggleIncidentSelection,
        runBulkAction,
    } = model;
    return (
        <TableRow
            key={incident.id}
            className="cursor-pointer"
            data-state={isSelected ? "selected" : undefined}
            onClick={onRowClick(() => router.push(`/incidents/${incident.id}`))}
        >
            <TableCell className="max-sm:hidden">
                <Checkbox
                    aria-label={`Select ${incident.title}`}
                    checked={isSelected}
                    onCheckedChange={(checked) =>
                        toggleIncidentSelection(incident.id, checked === true)
                    }
                />
            </TableCell>
            <TableCell className="w-full max-w-0">
                <Link
                    href={`/incidents/${incident.id}`}
                    className="flex items-center gap-3"
                >
                    <IncidentWell incident={incident} />
                    <span className="min-w-0 leading-5">
                        <span className="block truncate font-medium">
                            {incident.title}
                        </span>
                        <span className="block truncate text-muted-foreground text-xs">
                            {[
                                incident.monitors.length === 1
                                    ? incident.monitors[0].monitor.name
                                    : `${incident.monitors.length} monitors`,
                                incident.type === "automatic" && "automatic",
                                incident.statusPages.length > 0 && "public",
                            ]
                                .filter(Boolean)
                                .join(", ")}
                        </span>
                    </span>
                </Link>
            </TableCell>
            <TableCell className="max-md:hidden">
                <SeverityBadge severity={incident.severity} />
            </TableCell>
            <TableCell>
                <StatusBadge look={getIncidentStatusLook(incident)} />
            </TableCell>
            <TableCell
                className="text-muted-foreground max-md:hidden"
                // The minutes can tick over between the server and the browser.
                suppressHydrationWarning
            >
                {formatDistanceToNow(new Date(incident.startedAt), {
                    addSuffix: true,
                })}
            </TableCell>
            <TableCell className="w-px max-sm:hidden">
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
                            Actions for {incident.title}
                        </span>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                        <DropdownMenuItem
                            render={<Link href={`/incidents/${incident.id}`} />}
                        >
                            <FontAwesomeIcon icon={faEye} className="h-4 w-4" />
                            View details
                        </DropdownMenuItem>
                        {!isIncidentOver(incident) &&
                            !incident.acknowledgedAt && (
                                <DropdownMenuItem
                                    disabled={bulkIncidentAction.isPending}
                                    onSelect={() => {
                                        runBulkAction("acknowledge", [
                                            incident.id,
                                        ]);
                                    }}
                                >
                                    <FontAwesomeIcon
                                        icon={faHandshake}
                                        className="h-4 w-4"
                                    />
                                    Acknowledge
                                </DropdownMenuItem>
                            )}
                        {!incident.endedAt && (
                            <DropdownMenuItem
                                disabled={bulkIncidentAction.isPending}
                                onSelect={() => {
                                    runBulkAction("resolve", [incident.id]);
                                }}
                            >
                                <FontAwesomeIcon
                                    icon={faCircleCheck}
                                    className="h-4 w-4"
                                />
                                {isIncidentOver(incident) ? "Close" : "Resolve"}
                            </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            variant="destructive"
                            onSelect={() => {
                                setIncidentToDelete({
                                    id: incident.id,
                                    title: incident.title,
                                });
                            }}
                        >
                            <FontAwesomeIcon
                                icon={faTrash}
                                className="h-4 w-4"
                            />
                            Delete
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </TableCell>
        </TableRow>
    );
}

function IncidentsTableRows({ model }: { model: IncidentsTableModel }) {
    const {
        isLoading,
        listQuery,
        incidents,
        selectedIncidentIds,
        search,
        activeFilterCount,
    } = model;

    if (isLoading || !incidents || incidents.length === 0) {
        return (
            <TablePlaceholder colSpan={6} query={listQuery}>
                {search || activeFilterCount > 0 ? (
                    <EmptyList
                        icon={faMagnifyingGlass}
                        title="No incidents found"
                        description="Try another search or fewer filters."
                    />
                ) : (
                    <EmptyList
                        icon={faCircleCheck}
                        title="No incidents yet"
                        description="Problems that monitors find show up here, and so do the ones you report."
                    >
                        <Button render={<Link href="/incidents/new" />}>
                            Report incident
                        </Button>
                    </EmptyList>
                )}
            </TablePlaceholder>
        );
    }

    return incidents.map((incident) => (
        <IncidentTableRow
            key={incident.id}
            model={model}
            incident={incident}
            isSelected={selectedIncidentIds.has(incident.id)}
        />
    ));
}
function IncidentsDataTable({ model }: { model: IncidentsTableModel }) {
    const {
        currentPageIncidentIds,
        allCurrentPageSelected,
        someCurrentPageSelected,
        toggleCurrentPageSelection,
    } = model;
    return (
        <Table variant="card">
            <TableHeader>
                <TableRow>
                    <TableHead className="max-sm:hidden">
                        <Checkbox
                            aria-label="Select all incidents on this page"
                            disabled={currentPageIncidentIds.length === 0}
                            checked={allCurrentPageSelected}
                            indeterminate={
                                someCurrentPageSelected &&
                                !allCurrentPageSelected
                            }
                            onCheckedChange={(checked) =>
                                toggleCurrentPageSelection(checked === true)
                            }
                        />
                    </TableHead>
                    <TableHead>Incident</TableHead>
                    <TableHead className="max-md:hidden">Severity</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="max-md:hidden">Started</TableHead>
                    <TableHead className="max-sm:hidden">
                        <span className="sr-only">Actions</span>
                    </TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                <IncidentsTableRows model={model} />
            </TableBody>
        </Table>
    );
}

function IncidentsTableContentSection12({
    model,
}: {
    model: IncidentsTableModel;
}) {
    const {
        setFilters,
        page,
        setBulkDeleteIds,
        total,
        totalPages,
        selectedIds,
        selectedOpenIds,
        selectedUnacknowledgedOpenIds,
        selectedCount,
        visibleStart,
        visibleEnd,
        bulkIncidentAction,
        mergeIncidents,
        clearSelection,
        runBulkAction,
        openMergeDialog,
    } = model;
    return (
        <Frame>
            <FrameHeader>
                {total > 0
                    ? `${visibleStart} to ${visibleEnd} of ${total}`
                    : "All incidents"}
                {selectedCount > 0 && (
                    <div className="ml-auto flex flex-wrap items-center gap-2 font-normal">
                        <span className="mr-1 whitespace-nowrap">
                            {formatIncidentCount(selectedCount)} selected
                        </span>
                        <Button
                            variant="outline"
                            size="xs"
                            onClick={() =>
                                runBulkAction(
                                    "acknowledge",
                                    selectedUnacknowledgedOpenIds,
                                )
                            }
                            disabled={
                                bulkIncidentAction.isPending ||
                                selectedUnacknowledgedOpenIds.length === 0
                            }
                        >
                            <FontAwesomeIcon
                                icon={faHandshake}
                                className="h-4 w-4"
                            />
                            <span className="hidden sm:inline">
                                Acknowledge
                                {selectedUnacknowledgedOpenIds.length > 0
                                    ? ` (${selectedUnacknowledgedOpenIds.length})`
                                    : ""}
                            </span>
                        </Button>
                        <Button
                            variant="outline"
                            size="xs"
                            onClick={() =>
                                runBulkAction("resolve", selectedOpenIds)
                            }
                            disabled={
                                bulkIncidentAction.isPending ||
                                selectedOpenIds.length === 0
                            }
                        >
                            <FontAwesomeIcon
                                icon={faCircleCheck}
                                className="h-4 w-4"
                            />
                            <span className="hidden sm:inline">
                                Resolve
                                {selectedOpenIds.length > 0
                                    ? ` (${selectedOpenIds.length})`
                                    : ""}
                            </span>
                        </Button>
                        <Button
                            variant="outline"
                            size="xs"
                            onClick={openMergeDialog}
                            disabled={
                                bulkIncidentAction.isPending ||
                                mergeIncidents.isPending ||
                                selectedCount < 2
                            }
                        >
                            <FontAwesomeIcon
                                icon={faNetworkWired}
                                className="h-4 w-4"
                            />
                            <span className="hidden sm:inline">Merge</span>
                        </Button>
                        <Button
                            variant="destructive-outline"
                            size="xs"
                            onClick={() => setBulkDeleteIds(selectedIds)}
                            disabled={bulkIncidentAction.isPending}
                        >
                            <FontAwesomeIcon
                                icon={faTrash}
                                className="h-4 w-4"
                            />
                            <span className="hidden sm:inline">Delete</span>
                        </Button>
                        <Button
                            variant="ghost"
                            size="icon-xs"
                            aria-label="Clear selection"
                            onClick={clearSelection}
                            disabled={bulkIncidentAction.isPending}
                        >
                            <FontAwesomeIcon
                                icon={faXmark}
                                className="h-4 w-4"
                            />
                        </Button>
                    </div>
                )}
            </FrameHeader>
            <IncidentsDataTable model={model} />
            {totalPages > 1 && (
                <DataPagination
                    page={page}
                    totalPages={totalPages}
                    setPage={(next) => void setFilters({ page: next })}
                />
            )}
        </Frame>
    );
}
function IncidentsTableView({ model }: { model: IncidentsTableModel }) {
    const {
        bulkDeleteIds,
        setBulkDeleteIds,
        incidentToDelete,
        setIncidentToDelete,
        searchInput,
        setSearchInput,
        deleteIncident,
        isDeleting,
        bulkIncidentAction,
        runBulkAction,
    } = model;
    return (
        <div className="space-y-5">
            <IncidentsTableDialog1 model={model} />
            <ListHeader
                title="Incidents"
                search={searchInput}
                onSearchChange={setSearchInput}
            >
                <IncidentsTableFiltersSection4 model={model} />
                <Button render={<Link href="/incidents/new" />}>
                    <FontAwesomeIcon icon={faPlus} />
                    Report incident
                </Button>
            </ListHeader>

            <IncidentsTableContentSection12 model={model} />

            <AlertDialog
                open={bulkDeleteIds.length > 0}
                onOpenChange={(open) => {
                    if (!open && !bulkIncidentAction.isPending) {
                        setBulkDeleteIds([]);
                    }
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            Delete selected incidents?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            This action cannot be undone. This will permanently
                            delete {formatIncidentCount(bulkDeleteIds.length)}{" "}
                            and all of their activity history.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel
                            disabled={bulkIncidentAction.isPending}
                        >
                            Cancel
                        </AlertDialogCancel>
                        <Button
                            type="button"
                            variant="destructive"
                            onClick={() =>
                                runBulkAction("delete", bulkDeleteIds)
                            }
                            disabled={bulkIncidentAction.isPending}
                        >
                            {bulkIncidentAction.isPending ? (
                                <>
                                    <FontAwesomeIcon
                                        icon={faSpinner}
                                        className="mr-2 h-4 w-4 animate-spin"
                                    />
                                    Deleting...
                                </>
                            ) : (
                                "Delete"
                            )}
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <AlertDialog
                open={!!incidentToDelete}
                onOpenChange={(open) => !open && setIncidentToDelete(null)}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            Are you absolutely sure?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            This action cannot be undone. This will permanently
                            delete the incident &quot;
                            {incidentToDelete?.title}&quot; and all of its
                            activity history.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={isDeleting}>
                            Cancel
                        </AlertDialogCancel>
                        <Button
                            type="button"
                            variant="destructive"
                            onClick={() =>
                                incidentToDelete &&
                                deleteIncident(incidentToDelete.id)
                            }
                            disabled={isDeleting}
                        >
                            {isDeleting ? (
                                <>
                                    <FontAwesomeIcon
                                        icon={faSpinner}
                                        className="mr-2 h-4 w-4 animate-spin"
                                    />
                                    Deleting...
                                </>
                            ) : (
                                "Delete"
                            )}
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}

export function IncidentsTable() {
    const model = useIncidentsTableModel();
    return <IncidentsTableView model={model} />;
}
