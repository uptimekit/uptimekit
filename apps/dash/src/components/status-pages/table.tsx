"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
    faCheck,
    faEllipsis,
    faFilter,
    faGaugeHigh,
    faGlobe,
    faLock,
    faMagnifyingGlass,
    faPlus,
    faSpinner,
    faUpRightFromSquare,
} from "@/components/icons";
import { useStatusPageDomain } from "@/components/providers/status-page-domain-provider";
import { EmptyList, StatusWell } from "@/components/status";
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
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Frame, FrameHeader } from "@/components/ui/frame";
import { ListHeader } from "@/components/ui/list-header";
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
import { getStatusPageUrl } from "@/lib/status-page-url";
import { client, orpc } from "@/utils/orpc";
import { DataPagination } from "../ui/data-pagination";
import { MenuGroup, MenuGroupLabel } from "../ui/menu";
import { CreateStatusPageForm } from "./create-form";

interface StatusPageListItem {
    id: string;
    name: string;
    slug: string;
    domain: string | null;
    monitorsCount: number;
    subscribers: number;
    public: boolean;
    description: string | null;
}

function StatusPageRow({
    page,
    onOpen,
    onDelete,
}: {
    page: StatusPageListItem;
    onOpen: () => void;
    onDelete: () => void;
}) {
    const statusPageDomain = useStatusPageDomain();
    const statusPageUrl = getStatusPageUrl(page, statusPageDomain);
    return (
        <TableRow className="cursor-pointer" onClick={onRowClick(onOpen)}>
            <TableCell className="w-full max-w-0">
                <div className="flex items-center gap-3">
                    <StatusWell icon={faGaugeHigh} />
                    <div className="min-w-0 leading-5">
                        <Link
                            href={`/status-pages/${page.id}/settings` as Route}
                            className="block truncate font-medium"
                        >
                            {page.name}
                        </Link>
                        <a
                            href={statusPageUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="block w-fit max-w-full truncate text-muted-foreground text-xs hover:text-foreground"
                        >
                            {statusPageUrl.replace(/^https?:\/\//, "")}{" "}
                            <FontAwesomeIcon
                                icon={faUpRightFromSquare}
                                className="inline size-3 align-[-0.125em]"
                            />
                        </a>
                    </div>
                </div>
            </TableCell>
            <TableCell>
                <Badge variant="secondary">
                    <FontAwesomeIcon icon={page.public ? faGlobe : faLock} />
                    {page.public ? "Public" : "Private"}
                </Badge>
            </TableCell>
            <TableCell className="text-right tabular-nums max-md:hidden">
                {page.monitorsCount}
            </TableCell>
            <TableCell className="text-right tabular-nums max-md:hidden">
                {page.subscribers}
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
                        <span className="sr-only">Actions for {page.name}</span>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                        <MenuGroup>
                            <MenuGroupLabel>{page.name}</MenuGroupLabel>
                            <DropdownMenuItem
                                render={
                                    <a
                                        aria-label={`Open ${page.name} status page`}
                                        href={statusPageUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                    />
                                }
                            >
                                View page
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                variant="destructive"
                                onClick={onDelete}
                            >
                                Delete
                            </DropdownMenuItem>
                        </MenuGroup>
                    </DropdownMenuContent>
                </DropdownMenu>
            </TableCell>
        </TableRow>
    );
}

function StatusPagesToolbar({
    search,
    publicFilter,
    activeFilterCount,
    onSearchChange,
    onPublicFilterChange,
    onClearFilters,
    onCreate,
}: {
    search: string;
    publicFilter: boolean | undefined;
    activeFilterCount: number;
    onSearchChange: (value: string) => void;
    onPublicFilterChange: (value: boolean | undefined) => void;
    onClearFilters: () => void;
    onCreate: () => void;
}) {
    return (
        <ListHeader
            title="Status pages"
            search={search}
            onSearchChange={onSearchChange}
        >
            <DropdownMenu>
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
                <DropdownMenuContent align="end" className="w-56 p-2">
                    <div className="mb-2 px-2 font-semibold text-muted-foreground text-xs uppercase">
                        Visibility
                    </div>
                    {(
                        [
                            ["All", undefined],
                            ["Public", true],
                            ["Private", false],
                        ] as const
                    ).map(([label, value]) => (
                        <DropdownMenuItem
                            key={label}
                            onClick={() => onPublicFilterChange(value)}
                            className="flex justify-between"
                        >
                            {label}
                            {publicFilter === value && (
                                <FontAwesomeIcon
                                    icon={faCheck}
                                    className="h-4 w-4"
                                />
                            )}
                        </DropdownMenuItem>
                    ))}
                    {publicFilter !== undefined && (
                        <>
                            <div className="my-2 h-px bg-muted" />
                            <DropdownMenuItem
                                onClick={onClearFilters}
                                className="justify-center text-red-500 hover:text-red-600"
                            >
                                Clear filters
                            </DropdownMenuItem>
                        </>
                    )}
                </DropdownMenuContent>
            </DropdownMenu>
            <Button onClick={onCreate}>
                <FontAwesomeIcon icon={faPlus} />
                Create page
            </Button>
        </ListHeader>
    );
}

export function StatusPagesTable() {
    const router = useRouter();
    const queryClient = useQueryClient();
    const [createOpen, setCreateOpen] = useState(false);
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [pageToDelete, setPageToDelete] = useState<{
        id: string;
        name: string;
    } | null>(null);
    const [publicFilter, setPublicFilter] = useState<boolean | undefined>(
        undefined,
    );
    const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [page, setPage] = useState(1);
    const pageSize = 10;

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(search);
            setPage(1);
        }, 500);
        return () => clearTimeout(timer);
    }, [search]);

    const listQuery = useQuery(
        orpc.statusPages.list.queryOptions({
            input: {
                q: debouncedSearch || undefined,
                public: publicFilter,
                limit: pageSize,
                offset: (page - 1) * pageSize,
            },
        }),
    );
    const { data, isLoading } = listQuery;

    const statusPages = data?.items;
    const total = data?.total || 0;
    const totalPages = Math.ceil(total / pageSize);

    const deleteMutation = useMutation({
        mutationFn: async (id: string) => {
            await client.statusPages.delete({ id });
        },
        onSuccess: () => {
            queryClient.invalidateQueries({
                queryKey: orpc.statusPages.list.queryKey({
                    input: {
                        q: debouncedSearch || undefined,
                        public: publicFilter,
                        limit: pageSize,
                        offset: (page - 1) * pageSize,
                    },
                }),
            });
            setDeleteDialogOpen(false);
            setPageToDelete(null);
        },
    });

    const handleDeleteClick = (page: { id: string; name: string }) => {
        setPageToDelete(page);
        setDeleteDialogOpen(true);
    };

    const handleDeleteConfirm = () => {
        if (pageToDelete) {
            deleteMutation.mutate(pageToDelete.id);
        }
    };

    const clearFilters = () => {
        setSearch("");
        setPublicFilter(undefined);
        setPage(1);
    };

    const activeFilterCount = [publicFilter !== undefined].filter(
        Boolean,
    ).length;

    return (
        <div className="space-y-5">
            <CreateStatusPageForm
                open={createOpen}
                onOpenChange={setCreateOpen}
            />
            <StatusPagesToolbar
                search={search}
                publicFilter={publicFilter}
                activeFilterCount={activeFilterCount}
                onSearchChange={setSearch}
                onPublicFilterChange={(value) => {
                    setPublicFilter(value);
                    setPage(1);
                }}
                onClearFilters={clearFilters}
                onCreate={() => setCreateOpen(true)}
            />

            <Frame>
                <FrameHeader>
                    {total === 1 ? "1 status page" : `${total} status pages`}
                </FrameHeader>
                <Table variant="card">
                    <TableHeader>
                        <TableRow>
                            <TableHead>Status page</TableHead>
                            <TableHead>Visibility</TableHead>
                            <TableHead className="text-right max-md:hidden">
                                Monitors
                            </TableHead>
                            <TableHead className="text-right max-md:hidden">
                                Subscribers
                            </TableHead>
                            <TableHead>
                                <span className="sr-only">Actions</span>
                            </TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {isLoading ||
                        !statusPages ||
                        statusPages.length === 0 ? (
                            <TablePlaceholder colSpan={5} query={listQuery}>
                                {search || publicFilter !== undefined ? (
                                    <EmptyList
                                        icon={faMagnifyingGlass}
                                        title="No status pages found"
                                        description="Try another search or fewer filters."
                                    />
                                ) : (
                                    <EmptyList
                                        icon={faGaugeHigh}
                                        title="No status pages yet"
                                        description="Show your customers what is working."
                                    >
                                        <Button
                                            onClick={() => setCreateOpen(true)}
                                        >
                                            Create status page
                                        </Button>
                                    </EmptyList>
                                )}
                            </TablePlaceholder>
                        ) : (
                            statusPages.map(
                                (statusPage: StatusPageListItem) => (
                                    <StatusPageRow
                                        key={statusPage.id}
                                        page={statusPage}
                                        onOpen={() =>
                                            router.push(
                                                `/status-pages/${statusPage.id}/settings`,
                                            )
                                        }
                                        onDelete={() =>
                                            handleDeleteClick(statusPage)
                                        }
                                    />
                                ),
                            )
                        )}
                    </TableBody>
                </Table>

                <DataPagination
                    page={page}
                    totalPages={totalPages}
                    setPage={setPage}
                />
            </Frame>

            <AlertDialog
                open={deleteDialogOpen}
                onOpenChange={setDeleteDialogOpen}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete status page</AlertDialogTitle>
                        <AlertDialogDescription>
                            Are you sure you want to delete{" "}
                            <span className="font-semibold">
                                {pageToDelete?.name}
                            </span>
                            ? This action cannot be undone and will permanently
                            remove all associated data including monitors,
                            groups, and reports.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={deleteMutation.isPending}>
                            Cancel
                        </AlertDialogCancel>
                        <Button
                            type="button"
                            onClick={(e) => {
                                e.preventDefault();
                                handleDeleteConfirm();
                            }}
                            disabled={deleteMutation.isPending}
                            variant="destructive"
                        >
                            {deleteMutation.isPending ? (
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
