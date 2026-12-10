"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useStatusPageDomain } from "@/components/providers/status-page-domain-provider";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogClose,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogPanel,
    DialogPopup,
    DialogTitle,
} from "@/components/ui/dialog";
import {
    Form,
    FormControl,
    FormDescription,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { getStatusPageBaseDomain } from "@/lib/status-page-url";
import { toast } from "@/lib/toast";

import { client, orpc } from "@/utils/orpc";

const formSchema = z.object({
    name: z.string().min(1, "Name is required"),
    slug: z
        .string()
        .min(1, "Slug is required")
        .regex(
            /^[a-z0-9-]+$/,
            "Slug must contain only lowercase letters, numbers, and hyphens",
        ),
    isPrivate: z.boolean(),
});

type FormValues = z.infer<typeof formSchema>;

export function CreateStatusPageForm({
    open,
    onOpenChange,
    onSuccess,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSuccess?: () => void;
}) {
    const queryClient = useQueryClient();
    const statusPageDomain = useStatusPageDomain();
    const statusPageBaseDomain = getStatusPageBaseDomain(statusPageDomain);

    const form = useForm<FormValues>({
        resolver: zodResolver(formSchema),
        defaultValues: {
            name: "",
            slug: "",
            isPrivate: false,
        },
    });

    const { mutate, isPending } = useMutation({
        mutationFn: (data: FormValues) => client.statusPages.create(data),
        onSuccess: () => {
            toast.success({ title: "Status page created successfully" });
            queryClient.invalidateQueries({
                queryKey: orpc.statusPages.list.key(),
            });
            form.reset();
            onOpenChange(false);
            onSuccess?.();
        },
        onError: (error: Error) => {
            toast.error({
                title: error.message || "Failed to create status page",
            });
        },
    });

    function onSubmit(values: FormValues) {
        mutate(values);
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogPopup className="sm:max-w-[425px]">
                <DialogHeader>
                    <DialogTitle>Create Status Page</DialogTitle>
                    <DialogDescription>
                        Create a new status page to display your service status
                        to users.
                    </DialogDescription>
                </DialogHeader>
                <Form {...form}>
                    <form
                        onSubmit={form.handleSubmit(onSubmit)}
                        className="contents"
                    >
                        <DialogPanel className="space-y-4">
                            <FormField
                                control={form.control}
                                name="name"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>Name</FormLabel>
                                        <FormControl>
                                            <Input
                                                placeholder="My Status Page"
                                                {...field}
                                            />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />
                            <FormField
                                control={form.control}
                                name="slug"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>Slug</FormLabel>
                                        <FormControl>
                                            <div className="flex h-9 items-center rounded-md border border-input bg-transparent focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
                                                <span className="shrink-0 select-none pl-3 text-muted-foreground text-sm">
                                                    {statusPageBaseDomain}/
                                                </span>
                                                <Input
                                                    {...field}
                                                    className="h-full border-0 bg-transparent pl-1 shadow-none focus-visible:border-0 focus-visible:ring-0"
                                                    placeholder="my-page"
                                                />
                                            </div>
                                        </FormControl>
                                        <FormDescription>
                                            Your status page will be accessible
                                            at this URL.
                                        </FormDescription>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />
                        </DialogPanel>

                        <DialogFooter>
                            <DialogClose render={<Button variant="ghost" />}>
                                Cancel
                            </DialogClose>
                            <Button type="submit" disabled={isPending}>
                                {isPending
                                    ? "Creating..."
                                    : "Create Status Page"}
                            </Button>
                        </DialogFooter>
                    </form>
                </Form>
            </DialogPopup>
        </Dialog>
    );
}
