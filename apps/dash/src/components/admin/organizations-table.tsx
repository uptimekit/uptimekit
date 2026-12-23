"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { type Dispatch, type SetStateAction, useEffect, useState } from "react";
import { sileo } from "sileo";
import {
    faBuilding,
    faEllipsis,
    faPen,
    faPlus,
    faSpinner,
    faTrash,
} from "@/components/icons";
import { NameAvatar } from "@/components/name-avatar";
import { EmptyList } from "@/components/status";
import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { DataPagination } from "@/components/ui/data-pagination";
import {
    Dialog,
    DialogClose,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogPanel,
    DialogPopup,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Frame, FrameHeader } from "@/components/ui/frame";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ListHeader } from "@/components/ui/list-header";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TablePlaceholder,
    TableRow,
} from "@/components/ui/table";
import { client, orpc } from "@/utils/orpc";

interface OrganizationRow {
    id: string;
    name: string;
    slug: string;
    logo: string | null;
    createdAt: Date | string;
    memberCount: number;
    activeMonitorCount: number;
    totalMonitorCount: number;
    activeMonitorLimit: number | null;
    regionsPerMonitorLimit: number | null;
}

interface OrganizationFormState {
    activeMonitorLimit: string;
    logo: string;
    name: string;
    ownerEmail: string;
    regionsPerMonitorLimit: string;
    slug: string;
}

const emptyCreateForm: OrganizationFormState = {
    activeMonitorLimit: "",
    logo: "",
    name: "",
    ownerEmail: "",
    regionsPerMonitorLimit: "",
    slug: "",
};

function formatLimit(limit: number | null) {
    return limit === null ? "Unlimited" : String(limit);
}

function toInputValue(limit: number | null) {
    return limit === null ? "" : String(limit);
}

function toLimitValue(value: string) {
    return value.trim() === "" ? null : Number(value);
}

function slugFromName(name: string) {
    return name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

function hasValidLimits(
    form: Pick<
        OrganizationFormState,
        "activeMonitorLimit" | "regionsPerMonitorLimit"
    >,
) {
    for (const value of [
        form.activeMonitorLimit,
        form.regionsPerMonitorLimit,
    ]) {
        if (value.trim() === "") {
            continue;
        }

        const parsed = Number(value);
        if (!Number.isInteger(parsed) || parsed < 1) {
            return false;
        }
    }

    return true;
}

function getUsageText(result: {
    autoPausedMonitorCount: number;
    unpublishedIncidentCount: number;
}) {
    if (
        result.autoPausedMonitorCount > 0 ||
        result.unpublishedIncidentCount > 0
    ) {
        return `Updated. Auto-paused ${result.autoPausedMonitorCount} monitor(s) and unpublished ${result.unpublishedIncidentCount} incident link(s).`;
    }

    return "Organization updated";
}

function useOrganizationsTableModel() {
    const [searchQuery, setSearchQuery] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [page, setPage] = useState(1);
    const [createOpen, setCreateOpen] = useState(false);
    const [createForm, setCreateForm] =
        useState<OrganizationFormState>(emptyCreateForm);
    const [editingOrg, setEditingOrg] = useState<OrganizationRow | null>(null);
    const [editForm, setEditForm] = useState<OrganizationFormState>({
        ...emptyCreateForm,
    });
    const [deletingOrg, setDeletingOrg] = useState<OrganizationRow | null>(
        null,
    );
    const pageSize = 10;
    const queryClient = useQueryClient();

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchQuery);
            setPage(1);
        }, 500);
        return () => clearTimeout(timer);
    }, [searchQuery]);

    const listQuery = useQuery(
        orpc.organizations.list.queryOptions({
            input: {
                q: debouncedSearch || undefined,
                limit: pageSize,
                offset: (page - 1) * pageSize,
            },
        }),
    );
    const { data, isLoading } = listQuery;

    const organizations = (data?.items || []) as OrganizationRow[];
    const total = data?.total || 0;
    const totalPages = Math.ceil(total / pageSize);

    const invalidateOrganizations = async () => {
        await queryClient.invalidateQueries({
            queryKey: orpc.organizations.list.key(),
        });
        await queryClient.invalidateQueries({
            queryKey: orpc.organizations.getActiveQuota.key(),
        });
    };

    const createMutation = useMutation({
        mutationFn: async () =>
            client.organizations.create({
                activeMonitorLimit: toLimitValue(createForm.activeMonitorLimit),
                logo: createForm.logo.trim() || null,
                name: createForm.name.trim(),
                ownerEmail: createForm.ownerEmail.trim(),
                regionsPerMonitorLimit: toLimitValue(
                    createForm.regionsPerMonitorLimit,
                ),
                slug: createForm.slug.trim(),
            }),
        onSuccess: async () => {
            await invalidateOrganizations();
            sileo.success({ title: "Organization created" });
            setCreateOpen(false);
            setCreateForm(emptyCreateForm);
        },
        onError: (error: Error) => {
            sileo.error({
                title: error.message || "Failed to create organization",
            });
        },
    });

    const updateMutation = useMutation({
        mutationFn: async () => {
            if (!editingOrg) {
                throw new Error("No organization selected");
            }

            return client.organizations.update({
                id: editingOrg.id,
                activeMonitorLimit: toLimitValue(editForm.activeMonitorLimit),
                logo: editForm.logo.trim() || null,
                name: editForm.name.trim(),
                regionsPerMonitorLimit: toLimitValue(
                    editForm.regionsPerMonitorLimit,
                ),
                slug: editForm.slug.trim(),
            });
        },
        onSuccess: async (result) => {
            await invalidateOrganizations();
            sileo.success({ title: getUsageText(result) });
            setEditingOrg(null);
        },
        onError: (error: Error) => {
            sileo.error({
                title: error.message || "Failed to update organization",
            });
        },
    });

    const deleteMutation = useMutation({
        mutationFn: async (organizationId: string) =>
            client.organizations.delete({ id: organizationId }),
        onSuccess: async () => {
            await invalidateOrganizations();
            sileo.success({ title: "Organization deleted" });
            setDeletingOrg(null);
        },
        onError: (error: Error) => {
            sileo.error({
                title: error.message || "Failed to delete organization",
            });
        },
    });

    const createCanSave =
        createForm.name.trim().length >= 2 &&
        createForm.slug.trim().length >= 2 &&
        createForm.ownerEmail.trim().length > 0 &&
        hasValidLimits(createForm);

    const editCanSave =
        editForm.name.trim().length >= 2 &&
        editForm.slug.trim().length >= 2 &&
        hasValidLimits(editForm);

    const openEditDialog = (organization: OrganizationRow) => {
        setEditingOrg(organization);
        setEditForm({
            activeMonitorLimit: toInputValue(organization.activeMonitorLimit),
            logo: organization.logo || "",
            name: organization.name,
            ownerEmail: "",
            regionsPerMonitorLimit: toInputValue(
                organization.regionsPerMonitorLimit,
            ),
            slug: organization.slug,
        });
    };

    return {
        searchQuery,
        setSearchQuery,
        debouncedSearch,
        setDebouncedSearch,
        page,
        setPage,
        createOpen,
        setCreateOpen,
        createForm,
        setCreateForm,
        editingOrg,
        setEditingOrg,
        editForm,
        setEditForm,
        deletingOrg,
        setDeletingOrg,
        pageSize,
        queryClient,
        data,
        isLoading,
        listQuery,
        organizations,
        total,
        totalPages,
        invalidateOrganizations,
        createMutation,
        updateMutation,
        deleteMutation,
        createCanSave,
        editCanSave,
        openEditDialog,
    };
}

type OrganizationsTableModel = ReturnType<typeof useOrganizationsTableModel>;

function OrganizationsTableDataTable3({
    model,
}: {
    model: OrganizationsTableModel;
}) {
    const {
        searchQuery,
        setDeletingOrg,
        isLoading,
        listQuery,
        organizations,
        openEditDialog,
    } = model;
    return (
        <Table variant="card">
            <TableHeader>
                <TableRow>
                    <TableHead>Organization</TableHead>
                    <TableHead className="text-right">Members</TableHead>
                    <TableHead className="text-right">Monitors</TableHead>
                    <TableHead>Limits</TableHead>
                    <TableHead>
                        <span className="sr-only">Actions</span>
                    </TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {isLoading || organizations.length === 0 ? (
                    <TablePlaceholder colSpan={5} query={listQuery}>
                        <EmptyList
                            icon={faBuilding}
                            title="No organizations found"
                            description={
                                searchQuery
                                    ? "Try another search."
                                    : "Create one to start adding monitors."
                            }
                        />
                    </TablePlaceholder>
                ) : (
                    organizations.map((org) => (
                        <TableRow key={org.id}>
                            <TableCell className="min-w-56">
                                <div className="flex items-center gap-3">
                                    <Avatar className="size-9 rounded-lg">
                                        <AvatarImage
                                            src={org.logo || ""}
                                            alt=""
                                        />
                                        <AvatarFallback className="overflow-hidden rounded-[inherit]">
                                            <NameAvatar name={org.name} />
                                        </AvatarFallback>
                                    </Avatar>
                                    <div className="min-w-0 leading-5">
                                        <div className="font-medium">
                                            {org.name}
                                        </div>
                                        <div className="text-muted-foreground text-xs">
                                            {org.slug}, created{" "}
                                            {formatDistanceToNow(
                                                new Date(org.createdAt),
                                                { addSuffix: true },
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                                {org.memberCount}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                                {org.activeMonitorCount} active
                                <span className="text-muted-foreground">
                                    {" "}
                                    of {org.totalMonitorCount}
                                </span>
                            </TableCell>
                            <TableCell className="text-muted-foreground">
                                {formatLimit(org.activeMonitorLimit)} active,{" "}
                                {formatLimit(org.regionsPerMonitorLimit)}{" "}
                                regions each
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
                                            Actions for {org.name}
                                        </span>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end">
                                        <DropdownMenuItem
                                            onClick={() => openEditDialog(org)}
                                        >
                                            <FontAwesomeIcon
                                                icon={faPen}
                                                className="mr-2 h-4 w-4"
                                            />
                                            Edit Organization
                                        </DropdownMenuItem>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem
                                            onClick={() => setDeletingOrg(org)}
                                            className="text-red-500"
                                        >
                                            <FontAwesomeIcon
                                                icon={faTrash}
                                                className="mr-2 h-4 w-4"
                                            />
                                            Delete Organization
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            </TableCell>
                        </TableRow>
                    ))
                )}
            </TableBody>
        </Table>
    );
}

function OrganizationsTableDataTable2({
    model,
}: {
    model: OrganizationsTableModel;
}) {
    const { page, setPage, total, totalPages } = model;
    return (
        <Frame>
            <FrameHeader>
                {total === 1 ? "1 organization" : `${total} organizations`}
            </FrameHeader>
            <OrganizationsTableDataTable3 model={model} />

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

function OrganizationsTableDialog1({
    model,
}: {
    model: OrganizationsTableModel;
}) {
    const {
        searchQuery,
        setSearchQuery,
        createOpen,
        setCreateOpen,
        createForm,
        setCreateForm,
        createMutation,
        createCanSave,
    } = model;
    return (
        <div className="space-y-5">
            <ListHeader
                title="Organizations"
                search={searchQuery}
                onSearchChange={setSearchQuery}
            >
                <Dialog open={createOpen} onOpenChange={setCreateOpen}>
                    <DialogTrigger render={<Button />}>
                        <FontAwesomeIcon
                            icon={faPlus}
                            className="mr-2 h-4 w-4"
                        />
                        Create Organization
                    </DialogTrigger>
                    <DialogPopup className="sm:max-w-lg">
                        <DialogHeader>
                            <DialogTitle>Create Organization</DialogTitle>
                            <DialogDescription>
                                Create an organization for an existing owner
                                user.
                            </DialogDescription>
                        </DialogHeader>
                        <DialogPanel className="grid gap-4">
                            <div className="grid gap-4 sm:grid-cols-2">
                                <div className="space-y-2">
                                    <Label htmlFor="create-org-name">
                                        Name
                                    </Label>
                                    <Input
                                        id="create-org-name"
                                        value={createForm.name}
                                        onChange={(event) => {
                                            const name = event.target.value;
                                            setCreateForm((current) => ({
                                                ...current,
                                                name,
                                                slug: slugFromName(name),
                                            }));
                                        }}
                                        placeholder="Acme Corp"
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="create-org-slug">
                                        Slug
                                    </Label>
                                    <Input
                                        id="create-org-slug"
                                        value={createForm.slug}
                                        onChange={(event) =>
                                            setCreateForm((current) => ({
                                                ...current,
                                                slug: event.target.value,
                                            }))
                                        }
                                        placeholder="acme-corp"
                                    />
                                </div>
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="create-owner-email">
                                    Owner Email
                                </Label>
                                <Input
                                    id="create-owner-email"
                                    type="email"
                                    value={createForm.ownerEmail}
                                    onChange={(event) =>
                                        setCreateForm((current) => ({
                                            ...current,
                                            ownerEmail: event.target.value,
                                        }))
                                    }
                                    placeholder="owner@example.com"
                                />
                            </div>
                            <OrganizationFields
                                form={createForm}
                                idPrefix="create"
                                setForm={setCreateForm}
                            />
                        </DialogPanel>
                        <DialogFooter>
                            <DialogClose render={<Button variant="ghost" />}>
                                Cancel
                            </DialogClose>
                            <Button
                                onClick={() => createMutation.mutate()}
                                disabled={
                                    !createCanSave || createMutation.isPending
                                }
                            >
                                {createMutation.isPending && (
                                    <FontAwesomeIcon
                                        icon={faSpinner}
                                        className="mr-2 h-4 w-4 animate-spin"
                                    />
                                )}
                                Create Organization
                            </Button>
                        </DialogFooter>
                    </DialogPopup>
                </Dialog>
            </ListHeader>

            <OrganizationsTableDataTable2 model={model} />
        </div>
    );
}
function OrganizationsTableView({ model }: { model: OrganizationsTableModel }) {
    const {
        editingOrg,
        setEditingOrg,
        editForm,
        setEditForm,
        deletingOrg,
        setDeletingOrg,
        updateMutation,
        deleteMutation,
        editCanSave,
    } = model;
    return (
        <>
            <OrganizationsTableDialog1 model={model} />

            <Dialog
                open={!!editingOrg}
                onOpenChange={(open) => {
                    if (!open) {
                        setEditingOrg(null);
                    }
                }}
            >
                <DialogPopup className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Edit Organization</DialogTitle>
                        <DialogDescription>
                            Update organization details and quota limits.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogPanel className="grid gap-4">
                        <div className="rounded-lg border bg-muted/20 p-3 text-sm">
                            <p>
                                Current active usage:{" "}
                                <span className="font-medium">
                                    {editingOrg?.activeMonitorCount ?? 0}
                                </span>
                            </p>
                            <p className="text-muted-foreground">
                                Total saved monitors:{" "}
                                {editingOrg?.totalMonitorCount ?? 0}
                            </p>
                        </div>
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-2">
                                <Label htmlFor="edit-org-name">Name</Label>
                                <Input
                                    id="edit-org-name"
                                    value={editForm.name}
                                    onChange={(event) =>
                                        setEditForm((current) => ({
                                            ...current,
                                            name: event.target.value,
                                        }))
                                    }
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="edit-org-slug">Slug</Label>
                                <Input
                                    id="edit-org-slug"
                                    value={editForm.slug}
                                    onChange={(event) =>
                                        setEditForm((current) => ({
                                            ...current,
                                            slug: event.target.value,
                                        }))
                                    }
                                />
                            </div>
                        </div>
                        <OrganizationFields
                            form={editForm}
                            idPrefix="edit"
                            setForm={setEditForm}
                        />
                    </DialogPanel>
                    <DialogFooter>
                        <DialogClose render={<Button variant="ghost" />}>
                            Cancel
                        </DialogClose>
                        <Button
                            onClick={() => updateMutation.mutate()}
                            disabled={
                                !editingOrg ||
                                !editCanSave ||
                                updateMutation.isPending
                            }
                        >
                            {updateMutation.isPending && (
                                <FontAwesomeIcon
                                    icon={faSpinner}
                                    className="mr-2 h-4 w-4 animate-spin"
                                />
                            )}
                            Save Changes
                        </Button>
                    </DialogFooter>
                </DialogPopup>
            </Dialog>

            <AlertDialog
                open={!!deletingOrg}
                onOpenChange={(open) => {
                    if (!open) {
                        setDeletingOrg(null);
                    }
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            Delete organization?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            This will permanently delete{" "}
                            <span className="font-semibold">
                                {deletingOrg?.name}
                            </span>{" "}
                            and its monitors, status pages, incidents,
                            maintenance windows, integrations, API keys,
                            members, and invitations.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={deleteMutation.isPending}>
                            Cancel
                        </AlertDialogCancel>
                        <Button
                            type="button"
                            onClick={() => {
                                if (deletingOrg) {
                                    deleteMutation.mutate(deletingOrg.id);
                                }
                            }}
                            disabled={deleteMutation.isPending}
                            variant="destructive"
                        >
                            {deleteMutation.isPending && (
                                <FontAwesomeIcon
                                    icon={faSpinner}
                                    className="mr-2 h-4 w-4 animate-spin"
                                />
                            )}
                            Delete Organization
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}

export function OrganizationsTable() {
    const model = useOrganizationsTableModel();
    return <OrganizationsTableView model={model} />;
}

function OrganizationFields({
    form,
    idPrefix,
    setForm,
}: {
    form: OrganizationFormState;
    idPrefix: string;
    setForm: Dispatch<SetStateAction<OrganizationFormState>>;
}) {
    const validLimits = hasValidLimits(form);

    return (
        <>
            <div className="space-y-2">
                <Label htmlFor={`${idPrefix}-org-logo`}>Logo URL</Label>
                <Input
                    id={`${idPrefix}-org-logo`}
                    value={form.logo}
                    onChange={(event) =>
                        setForm((current) => ({
                            ...current,
                            logo: event.target.value,
                        }))
                    }
                    placeholder="https://example.com/logo.png"
                />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                    <Label htmlFor={`${idPrefix}-active-limit`}>
                        Active monitor limit
                    </Label>
                    <Input
                        id={`${idPrefix}-active-limit`}
                        type="number"
                        min={1}
                        placeholder="Unlimited"
                        value={form.activeMonitorLimit}
                        onChange={(event) =>
                            setForm((current) => ({
                                ...current,
                                activeMonitorLimit: event.target.value,
                            }))
                        }
                    />
                </div>
                <div className="space-y-2">
                    <Label htmlFor={`${idPrefix}-regions-limit`}>
                        Regions per monitor
                    </Label>
                    <Input
                        id={`${idPrefix}-regions-limit`}
                        type="number"
                        min={1}
                        placeholder="Unlimited"
                        value={form.regionsPerMonitorLimit}
                        onChange={(event) =>
                            setForm((current) => ({
                                ...current,
                                regionsPerMonitorLimit: event.target.value,
                            }))
                        }
                    />
                </div>
            </div>
            {!validLimits && (
                <p className="text-destructive text-sm">
                    Limits must be whole numbers greater than or equal to 1, or
                    left blank for unlimited.
                </p>
            )}
        </>
    );
}
