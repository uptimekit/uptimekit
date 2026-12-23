"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { useEffect, useState } from "react";
import { sileo } from "sileo";
import {
    faBan,
    faEllipsis,
    faPen,
    faPlus,
    faShieldHalved,
    faSpinner,
    faTrash,
    faUsers,
    faUserXmark,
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
import { Badge } from "@/components/ui/badge";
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
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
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

interface User {
    id: string;
    name: string;
    email: string;
    image: string | null;
    role: string | null;
    banned: boolean | null;
    banReason: string | null;
    banExpires: Date | string | null;
    createdAt: Date | string;
}

type UserRole = "admin" | "user";
type UserStatus = "active" | "banned";

const roleFilterOptions = [
    { label: "All Roles", value: "all" },
    { label: "Admins", value: "admin" },
    { label: "Users", value: "user" },
] as const;

const statusFilterOptions = [
    { label: "All Statuses", value: "all" },
    { label: "Active", value: "active" },
    { label: "Banned", value: "banned" },
] as const;

const roleOptions = [
    { label: "User", value: "user" },
    { label: "Admin", value: "admin" },
] as const;

const statusOptions = [
    { label: "Active", value: "active" },
    { label: "Banned", value: "banned" },
] as const;

function getUserRole(user: User): UserRole {
    return user.role === "admin" ? "admin" : "user";
}

function toDateTimeLocal(value: Date | string | null) {
    if (!value) {
        return "";
    }

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return "";
    }

    const localDate = new Date(
        date.getTime() - date.getTimezoneOffset() * 60_000,
    );
    return localDate.toISOString().slice(0, 16);
}

function toIsoDateTime(value: string) {
    return value ? new Date(value).toISOString() : null;
}

function useUsersTableModel() {
    const queryClient = useQueryClient();
    const [searchQuery, setSearchQuery] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [roleFilter, setRoleFilter] = useState<"all" | "admin" | "user">(
        "all",
    );
    const [statusFilter, setStatusFilter] = useState<
        "all" | "active" | "banned"
    >("all");
    const [page, setPage] = useState(1);
    const [createOpen, setCreateOpen] = useState(false);
    const [createForm, setCreateForm] = useState({
        email: "",
        name: "",
        password: "",
        role: "user" as UserRole,
    });
    const [editOpen, setEditOpen] = useState(false);
    const [editingUser, setEditingUser] = useState<User | null>(null);
    const [editForm, setEditForm] = useState({
        banExpires: "",
        banReason: "",
        email: "",
        image: "",
        name: "",
        newPassword: "",
        role: "user" as UserRole,
        status: "active" as UserStatus,
    });
    const [deletingUser, setDeletingUser] = useState<User | null>(null);
    const pageSize = 10;

    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchQuery);
            setPage(1);
        }, 500);
        return () => clearTimeout(timer);
    }, [searchQuery]);

    const { data, isLoading } = useQuery(
        orpc.users.list.queryOptions({
            input: {
                q: debouncedSearch || undefined,
                role: roleFilter,
                status: statusFilter,
                limit: pageSize,
                offset: (page - 1) * pageSize,
            },
        }),
    );

    const invalidateUsers = () => {
        queryClient.invalidateQueries({ queryKey: orpc.users.list.key() });
    };

    const banMutation = useMutation({
        mutationFn: async (userId: string) => {
            await client.users.ban({ id: userId });
        },
        onSuccess: () => {
            sileo.success({ title: "User banned successfully" });
            invalidateUsers();
        },
        onError: (error: Error) => {
            sileo.error({ title: error.message });
        },
    });

    const unbanMutation = useMutation({
        mutationFn: async (userId: string) => {
            await client.users.unban({ id: userId });
        },
        onSuccess: () => {
            sileo.success({ title: "User unbanned successfully" });
            invalidateUsers();
        },
        onError: (error: Error) => {
            sileo.error({ title: error.message });
        },
    });

    const setRoleMutation = useMutation({
        mutationFn: async ({ id, role }: { id: string; role: UserRole }) => {
            await client.users.setRole({ id, role });
        },
        onSuccess: () => {
            sileo.success({ title: "User role updated successfully" });
            invalidateUsers();
        },
        onError: (error: Error) => {
            sileo.error({ title: error.message });
        },
    });

    const createMutation = useMutation({
        mutationFn: async () => {
            await client.users.create({
                email: createForm.email.trim(),
                name: createForm.name.trim(),
                password: createForm.password,
                role: createForm.role,
            });
        },
        onSuccess: () => {
            sileo.success({ title: "User created successfully" });
            setCreateOpen(false);
            setCreateForm({ email: "", name: "", password: "", role: "user" });
            invalidateUsers();
        },
        onError: (error: Error) => {
            sileo.error({ title: error.message });
        },
    });

    const updateMutation = useMutation({
        mutationFn: async () => {
            if (!editingUser) {
                throw new Error("No user selected");
            }

            await client.users.update({
                id: editingUser.id,
                banExpires:
                    editForm.status === "banned"
                        ? toIsoDateTime(editForm.banExpires)
                        : null,
                banReason:
                    editForm.status === "banned"
                        ? editForm.banReason.trim() || null
                        : null,
                banned: editForm.status === "banned",
                email: editForm.email.trim(),
                image: editForm.image.trim() || null,
                name: editForm.name.trim(),
                newPassword: editForm.newPassword || undefined,
                role: editForm.role,
            });
        },
        onSuccess: () => {
            sileo.success({ title: "User updated successfully" });
            setEditOpen(false);
            setEditingUser(null);
            setEditForm({
                banExpires: "",
                banReason: "",
                email: "",
                image: "",
                name: "",
                newPassword: "",
                role: "user",
                status: "active",
            });
            invalidateUsers();
        },
        onError: (error: Error) => {
            sileo.error({ title: error.message });
        },
    });

    const deleteMutation = useMutation({
        mutationFn: async (userId: string) => {
            await client.users.delete({ id: userId });
        },
        onSuccess: () => {
            sileo.success({ title: "User deleted successfully" });
            setDeletingUser(null);
            invalidateUsers();
        },
        onError: (error: Error) => {
            sileo.error({ title: error.message });
        },
    });

    const openEditDialog = (user: User) => {
        setEditingUser(user);
        setEditForm({
            banExpires: toDateTimeLocal(user.banExpires),
            banReason: user.banReason || "",
            email: user.email,
            image: user.image || "",
            name: user.name,
            newPassword: "",
            role: getUserRole(user),
            status: user.banned ? "banned" : "active",
        });
        setEditOpen(true);
    };

    const users = (data?.items || []) as User[];
    const total = data?.total || 0;
    const totalPages = Math.ceil(total / pageSize);
    const createDisabled =
        !createForm.name.trim() ||
        !createForm.email.trim() ||
        createForm.password.length < 8 ||
        createMutation.isPending;
    const editDisabled =
        !editingUser ||
        !editForm.name.trim() ||
        !editForm.email.trim() ||
        (editForm.newPassword.length > 0 && editForm.newPassword.length < 8) ||
        updateMutation.isPending;

    return {
        queryClient,
        searchQuery,
        setSearchQuery,
        debouncedSearch,
        setDebouncedSearch,
        roleFilter,
        setRoleFilter,
        statusFilter,
        setStatusFilter,
        page,
        setPage,
        createOpen,
        setCreateOpen,
        createForm,
        setCreateForm,
        editOpen,
        setEditOpen,
        editingUser,
        setEditingUser,
        editForm,
        setEditForm,
        deletingUser,
        setDeletingUser,
        pageSize,
        data,
        isLoading,
        invalidateUsers,
        banMutation,
        unbanMutation,
        setRoleMutation,
        createMutation,
        updateMutation,
        deleteMutation,
        openEditDialog,
        users,
        total,
        totalPages,
        createDisabled,
        editDisabled,
    };
}

type UsersTableModel = ReturnType<typeof useUsersTableModel>;

function UsersTableDialog1({ model }: { model: UsersTableModel }) {
    const {
        searchQuery,
        setSearchQuery,
        createOpen,
        setCreateOpen,
        createForm,
        setCreateForm,
        createMutation,
        createDisabled,
    } = model;
    return (
        <ListHeader
            title="Users"
            search={searchQuery}
            onSearchChange={setSearchQuery}
        >
            <UsersFilters model={model} />
            <Dialog open={createOpen} onOpenChange={setCreateOpen}>
                <DialogTrigger render={<Button />}>
                    <FontAwesomeIcon icon={faPlus} className="mr-2 h-4 w-4" />
                    Create User
                </DialogTrigger>
                <DialogPopup className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Create User</DialogTitle>
                        <DialogDescription>
                            Create a new account with an initial password.
                        </DialogDescription>
                    </DialogHeader>
                    <DialogPanel className="grid gap-4">
                        <div className="space-y-2">
                            <Label htmlFor="create-name">Name</Label>
                            <Input
                                id="create-name"
                                value={createForm.name}
                                onChange={(event) =>
                                    setCreateForm((current) => ({
                                        ...current,
                                        name: event.target.value,
                                    }))
                                }
                                placeholder="John Doe"
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="create-email">Email</Label>
                            <Input
                                id="create-email"
                                type="email"
                                value={createForm.email}
                                onChange={(event) =>
                                    setCreateForm((current) => ({
                                        ...current,
                                        email: event.target.value,
                                    }))
                                }
                                placeholder="john@example.com"
                            />
                        </div>
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-2">
                                <Label htmlFor="create-password">
                                    Password
                                </Label>
                                <Input
                                    id="create-password"
                                    type="password"
                                    value={createForm.password}
                                    onChange={(event) =>
                                        setCreateForm((current) => ({
                                            ...current,
                                            password: event.target.value,
                                        }))
                                    }
                                    placeholder="Min. 8 characters"
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="create-role">Role</Label>
                                <Select
                                    value={createForm.role}
                                    onValueChange={(value) =>
                                        setCreateForm((current) => ({
                                            ...current,
                                            role: value as UserRole,
                                        }))
                                    }
                                >
                                    <SelectTrigger id="create-role">
                                        <SelectValue>
                                            {
                                                roleOptions.find(
                                                    (option) =>
                                                        option.value ===
                                                        createForm.role,
                                                )?.label
                                            }
                                        </SelectValue>
                                    </SelectTrigger>
                                    <SelectContent>
                                        {roleOptions.map(({ label, value }) => (
                                            <SelectItem
                                                key={value}
                                                value={value}
                                            >
                                                {label}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        </div>
                    </DialogPanel>
                    <DialogFooter>
                        <DialogClose render={<Button variant="ghost" />}>
                            Cancel
                        </DialogClose>
                        <Button
                            onClick={() => createMutation.mutate()}
                            disabled={createDisabled}
                        >
                            {createMutation.isPending && (
                                <FontAwesomeIcon
                                    icon={faSpinner}
                                    className="mr-2 h-4 w-4 animate-spin"
                                />
                            )}
                            Create User
                        </Button>
                    </DialogFooter>
                </DialogPopup>
            </Dialog>
        </ListHeader>
    );
}

function UsersFilters({ model }: { model: UsersTableModel }) {
    const {
        roleFilter,
        setRoleFilter,
        statusFilter,
        setStatusFilter,
        setPage,
    } = model;
    return (
        <>
            <Select
                value={roleFilter}
                onValueChange={(value) => {
                    setRoleFilter(value as "all" | "admin" | "user");
                    setPage(1);
                }}
            >
                <SelectTrigger className="w-[130px]">
                    <SelectValue>
                        {
                            roleFilterOptions.find(
                                (option) => option.value === roleFilter,
                            )?.label
                        }
                    </SelectValue>
                </SelectTrigger>
                <SelectContent>
                    {roleFilterOptions.map(({ label, value }) => (
                        <SelectItem key={value} value={value}>
                            {label}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            <Select
                value={statusFilter}
                onValueChange={(value) => {
                    setStatusFilter(value as "all" | "active" | "banned");
                    setPage(1);
                }}
            >
                <SelectTrigger className="w-[130px]">
                    <SelectValue>
                        {
                            statusFilterOptions.find(
                                (option) => option.value === statusFilter,
                            )?.label
                        }
                    </SelectValue>
                </SelectTrigger>
                <SelectContent>
                    {statusFilterOptions.map(({ label, value }) => (
                        <SelectItem key={value} value={value}>
                            {label}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </>
    );
}

function UsersTableDataTable4({ model }: { model: UsersTableModel }) {
    const {
        searchQuery,
        roleFilter,
        statusFilter,
        setDeletingUser,
        isLoading,
        banMutation,
        unbanMutation,
        setRoleMutation,
        openEditDialog,
        users,
    } = model;
    return (
        <TableBody>
            {isLoading || users.length === 0 ? (
                <TablePlaceholder colSpan={4} isLoading={isLoading}>
                    <EmptyList
                        icon={faUsers}
                        title="No users found"
                        description="Try another search or fewer filters."
                    />
                </TablePlaceholder>
            ) : (
                users.map((user) => (
                    <TableRow key={user.id}>
                        <TableCell className="min-w-56">
                            <div className="flex items-center gap-3">
                                <Avatar className="size-9 rounded-lg">
                                    <AvatarImage
                                        src={user.image || ""}
                                        alt=""
                                    />
                                    <AvatarFallback className="overflow-hidden rounded-[inherit]">
                                        <NameAvatar name={user.name} />
                                    </AvatarFallback>
                                </Avatar>
                                <div className="min-w-0 leading-5">
                                    <div className="font-medium">
                                        {user.name}
                                    </div>
                                    <div className="text-muted-foreground text-xs">
                                        {user.email}
                                    </div>
                                </div>
                            </div>
                        </TableCell>
                        <TableCell>
                            <div className="flex gap-1.5">
                                <Badge
                                    variant={
                                        user.role === "admin"
                                            ? "info"
                                            : "secondary"
                                    }
                                >
                                    {user.role === "admin" ? "Admin" : "User"}
                                </Badge>
                                {user.banned && (
                                    <Badge variant="error">
                                        <FontAwesomeIcon icon={faBan} />
                                        Banned
                                    </Badge>
                                )}
                            </div>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                            {formatDistanceToNow(new Date(user.createdAt), {
                                addSuffix: true,
                            })}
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
                                        Actions for {user.name}
                                    </span>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                    <DropdownMenuItem
                                        onClick={() => openEditDialog(user)}
                                    >
                                        <FontAwesomeIcon
                                            icon={faPen}
                                            className="mr-2 h-4 w-4"
                                        />
                                        Edit User
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    {user.role === "admin" ? (
                                        <DropdownMenuItem
                                            onClick={() =>
                                                setRoleMutation.mutate({
                                                    id: user.id,
                                                    role: "user",
                                                })
                                            }
                                        >
                                            <FontAwesomeIcon
                                                icon={faShieldHalved}
                                                className="mr-2 h-4 w-4"
                                            />
                                            Remove Admin
                                        </DropdownMenuItem>
                                    ) : (
                                        <DropdownMenuItem
                                            onClick={() =>
                                                setRoleMutation.mutate({
                                                    id: user.id,
                                                    role: "admin",
                                                })
                                            }
                                        >
                                            <FontAwesomeIcon
                                                icon={faShieldHalved}
                                                className="mr-2 h-4 w-4"
                                            />
                                            Make Admin
                                        </DropdownMenuItem>
                                    )}
                                    {user.banned ? (
                                        <DropdownMenuItem
                                            onClick={() =>
                                                unbanMutation.mutate(user.id)
                                            }
                                        >
                                            <FontAwesomeIcon
                                                icon={faUserXmark}
                                                className="mr-2 h-4 w-4"
                                            />
                                            Unban User
                                        </DropdownMenuItem>
                                    ) : (
                                        <DropdownMenuItem
                                            onClick={() =>
                                                banMutation.mutate(user.id)
                                            }
                                            className="text-red-500"
                                        >
                                            <FontAwesomeIcon
                                                icon={faBan}
                                                className="mr-2 h-4 w-4"
                                            />
                                            Ban User
                                        </DropdownMenuItem>
                                    )}
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                        onClick={() => setDeletingUser(user)}
                                        className="text-red-500"
                                    >
                                        <FontAwesomeIcon
                                            icon={faTrash}
                                            className="mr-2 h-4 w-4"
                                        />
                                        Delete User
                                    </DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </TableCell>
                    </TableRow>
                ))
            )}
        </TableBody>
    );
}

function UsersTableDataTable3({ model }: { model: UsersTableModel }) {
    return (
        <Table variant="card">
            <TableHeader>
                <TableRow>
                    <TableHead>User</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Joined</TableHead>
                    <TableHead>
                        <span className="sr-only">Actions</span>
                    </TableHead>
                </TableRow>
            </TableHeader>
            <UsersTableDataTable4 model={model} />
        </Table>
    );
}

function UsersTableDataTable2({ model }: { model: UsersTableModel }) {
    const { page, setPage, total, totalPages } = model;
    return (
        <Frame>
            <FrameHeader>
                {total === 1 ? "1 user" : `${total} users`}
            </FrameHeader>
            <UsersTableDataTable3 model={model} />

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

function UsersTableDialog5({ model }: { model: UsersTableModel }) {
    const {
        editOpen,
        setEditOpen,
        setEditingUser,
        editForm,
        setEditForm,
        updateMutation,
        editDisabled,
    } = model;
    return (
        <Dialog
            open={editOpen}
            onOpenChange={(open) => {
                setEditOpen(open);
                if (!open) {
                    setEditingUser(null);
                }
            }}
        >
            <DialogPopup className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>Edit User</DialogTitle>
                    <DialogDescription>
                        Update profile details, access, status, or password.
                    </DialogDescription>
                </DialogHeader>
                <DialogPanel className="grid gap-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                            <Label htmlFor="edit-name">Name</Label>
                            <Input
                                id="edit-name"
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
                            <Label htmlFor="edit-email">Email</Label>
                            <Input
                                id="edit-email"
                                type="email"
                                value={editForm.email}
                                onChange={(event) =>
                                    setEditForm((current) => ({
                                        ...current,
                                        email: event.target.value,
                                    }))
                                }
                            />
                        </div>
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="edit-image">Image URL</Label>
                        <Input
                            id="edit-image"
                            value={editForm.image}
                            onChange={(event) =>
                                setEditForm((current) => ({
                                    ...current,
                                    image: event.target.value,
                                }))
                            }
                            placeholder="https://example.com/avatar.png"
                        />
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                            <Label htmlFor="edit-role">Role</Label>
                            <Select
                                value={editForm.role}
                                onValueChange={(value) =>
                                    setEditForm((current) => ({
                                        ...current,
                                        role: value as UserRole,
                                    }))
                                }
                            >
                                <SelectTrigger id="edit-role">
                                    <SelectValue>
                                        {
                                            roleOptions.find(
                                                (option) =>
                                                    option.value ===
                                                    editForm.role,
                                            )?.label
                                        }
                                    </SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                    {roleOptions.map(({ label, value }) => (
                                        <SelectItem key={value} value={value}>
                                            {label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="edit-status">Status</Label>
                            <Select
                                value={editForm.status}
                                onValueChange={(value) =>
                                    setEditForm((current) => ({
                                        ...current,
                                        status: value as UserStatus,
                                    }))
                                }
                            >
                                <SelectTrigger id="edit-status">
                                    <SelectValue>
                                        {
                                            statusOptions.find(
                                                (option) =>
                                                    option.value ===
                                                    editForm.status,
                                            )?.label
                                        }
                                    </SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                    {statusOptions.map(({ label, value }) => (
                                        <SelectItem key={value} value={value}>
                                            {label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                    {editForm.status === "banned" && (
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div className="space-y-2">
                                <Label htmlFor="edit-ban-reason">
                                    Ban Reason
                                </Label>
                                <Input
                                    id="edit-ban-reason"
                                    value={editForm.banReason}
                                    onChange={(event) =>
                                        setEditForm((current) => ({
                                            ...current,
                                            banReason: event.target.value,
                                        }))
                                    }
                                    placeholder="Optional"
                                />
                            </div>
                            <div className="space-y-2">
                                <Label htmlFor="edit-ban-expires">
                                    Ban Expires
                                </Label>
                                <Input
                                    id="edit-ban-expires"
                                    type="datetime-local"
                                    value={editForm.banExpires}
                                    onChange={(event) =>
                                        setEditForm((current) => ({
                                            ...current,
                                            banExpires: event.target.value,
                                        }))
                                    }
                                />
                            </div>
                        </div>
                    )}
                    <div className="space-y-2">
                        <Label htmlFor="edit-password">New Password</Label>
                        <Input
                            id="edit-password"
                            type="password"
                            value={editForm.newPassword}
                            onChange={(event) =>
                                setEditForm((current) => ({
                                    ...current,
                                    newPassword: event.target.value,
                                }))
                            }
                            placeholder="Leave blank to keep current password"
                        />
                    </div>
                </DialogPanel>
                <DialogFooter>
                    <DialogClose render={<Button variant="ghost" />}>
                        Cancel
                    </DialogClose>
                    <Button
                        onClick={() => updateMutation.mutate()}
                        disabled={editDisabled}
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
    );
}
function UsersTableView({ model }: { model: UsersTableModel }) {
    const { page, deletingUser, setDeletingUser, deleteMutation } = model;
    return (
        <div className="space-y-5">
            <UsersTableDialog1 model={model} />

            <UsersTableDataTable2 model={model} />

            <UsersTableDialog5 model={model} />

            <AlertDialog
                open={!!deletingUser}
                onOpenChange={(open) => {
                    if (!open) {
                        setDeletingUser(null);
                    }
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete user?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This will permanently delete{" "}
                            <span className="font-semibold">
                                {deletingUser?.name}
                            </span>
                            . Their historical incident and status-page entries
                            will remain without an assigned user.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={deleteMutation.isPending}>
                            Cancel
                        </AlertDialogCancel>
                        <Button
                            type="button"
                            onClick={() => {
                                if (deletingUser) {
                                    deleteMutation.mutate(deletingUser.id);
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
                            Delete User
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}

export function UsersTable() {
    const model = useUsersTableModel();
    return <UsersTableView model={model} />;
}
