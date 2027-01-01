"use client";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { zodResolver } from "@hookform/resolvers/zod";
import {
    keepPreviousData,
    useMutation,
    useQuery,
    useQueryClient,
} from "@tanstack/react-query";
import { MAX_LINKED_STATUS_PAGES } from "@uptimekit/api/lib/status-page-links";
import {
    beaconLookSchema,
    defaultBeaconLook,
    defaultUppiesLook,
    getStatusPageThemeDefinition,
    normalizeBeaconLook,
    normalizeStatusPageThemeId,
    type StatusPageThemeCapabilities,
    statusPageThemeIds,
    statusPageThemes,
    uppiesAnnouncementColors,
    uppiesCorners,
    uppiesFonts,
    uppiesSurfaces,
} from "@uptimekit/config/status-page-themes";
import Image from "next/image";
import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { sileo as toast } from "sileo";
import * as z from "zod";
import {
    faChevronDown,
    faGrip,
    faImage,
    faList,
    faSpinner,
    faUpRightFromSquare,
} from "@/components/icons";
import { useStatusPageDomain } from "@/components/providers/status-page-domain-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
    Collapsible,
    CollapsibleContent,
    CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
    Combobox,
    ComboboxChip,
    ComboboxChips,
    ComboboxChipsInput,
    ComboboxEmpty,
    ComboboxItem,
    ComboboxList,
    ComboboxPopup,
    ComboboxValue,
} from "@/components/ui/combobox";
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
import {
    InputGroup,
    InputGroupAddon,
    InputGroupInput,
    InputGroupText,
} from "@/components/ui/input-group";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { SaveBar } from "@/components/ui/save-bar";
import {
    Select,
    SelectGroup,
    SelectGroupLabel,
    SelectItem,
    SelectPopup,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { getStatusPageBaseDomain } from "@/lib/status-page-url";
import { cn } from "@/lib/utils";
import { normalizeUppiesLook } from "@/status-page/lib/status-page-config";
import { client, orpc } from "@/utils/orpc";
import { BeaconLookSection, UppiesLookSection } from "./look-sections";
import { StatusPagePreview } from "./status-page-preview";

const settingsSchema = z.object({
    name: z.string().min(1, "Company name is required"),
    slug: z.string().min(1, "Subdomain is required"),
    logoUrl: z.url("Must be a valid URL").optional().or(z.literal("")),
    faviconUrl: z.url("Must be a valid URL").optional().or(z.literal("")),
    websiteUrl: z.url("Must be a valid URL").optional().or(z.literal("")),
    contactUrl: z
        .email("Must be a valid email")
        .or(z.url("Must be a valid URL"))
        .optional()
        .or(z.literal("")),
    themeId: z.enum(statusPageThemeIds).optional(),
    theme: z.enum(["light", "dark", "system"]),
    headerLayout: z.enum(["vertical", "horizontal"]),
    barStyle: z.enum(["normal", "length", "signal"]),
    barDays: z.enum(["30", "60", "90"]),
    percentDigits: z.number().int().min(2).max(6),
    defaultSectionCollapsible: z.boolean(),
    defaultSectionCollapsed: z.boolean(),
    customCss: z.string().max(50_000, "Custom CSS is too long").optional(),
    customDomain: z.string().optional().or(z.literal("")),
    isPrivate: z.boolean(),
    password: z
        .string()
        .min(6, "Password must be at least 6 characters")
        .optional()
        .or(z.literal("")),
    linkedStatusPageIds: z
        .array(z.string())
        .max(
            MAX_LINKED_STATUS_PAGES,
            `You can link up to ${MAX_LINKED_STATUS_PAGES} status pages`,
        ),
    beacon: beaconLookSchema,
    uppies: z.object({
        accentHue: z
            .number("Hue must be a number")
            .int("Hue must be a whole number")
            .min(0, "Hue goes from 0 to 360")
            .max(360, "Hue goes from 0 to 360"),
        surface: z.enum(uppiesSurfaces),
        corners: z.enum(uppiesCorners),
        font: z.enum(uppiesFonts),
        showStatusIcon: z.boolean(),
        tagline: z.string().max(200),
        footerText: z.string().max(500),
        announcement: z.string().max(1000),
        announcementColor: z.enum(uppiesAnnouncementColors),
        navLinks: z.string().max(2000),
    }),
});

type SettingsFormValues = z.infer<typeof settingsSchema>;

function getSettingsFormValues(statusPage: any): SettingsFormValues {
    const design = (statusPage?.design as any) || {};

    return {
        name: statusPage?.name || "",
        slug: statusPage?.slug || "",
        logoUrl: design.logoUrl || "",
        faviconUrl: design.faviconUrl || "",
        websiteUrl: design.websiteUrl || "",
        contactUrl: design.contactUrl || "",
        themeId: normalizeStatusPageThemeId(design.themeId),
        theme: design.theme || "light",
        headerLayout: design.headerLayout || "vertical",
        barStyle:
            design.barStyle === "length" || design.barStyle === "signal"
                ? design.barStyle
                : "normal",
        barDays: String(design.barDays || 90) as "30" | "60" | "90",
        percentDigits: Number(design.percentDigits ?? 2),
        defaultSectionCollapsible: design.defaultSectionCollapsible !== false,
        defaultSectionCollapsed: Boolean(
            design.defaultSectionCollapsible !== false &&
                design.defaultSectionCollapsed,
        ),
        customCss: design.customCss || "",
        customDomain: statusPage?.domain || "",
        isPrivate: statusPage ? !statusPage.public : false,
        password: "",
        linkedStatusPageIds:
            statusPage?.linkedStatusPages?.map(
                (page: LinkableStatusPage) => page.id,
            ) ?? [],
        beacon: normalizeBeaconLook(design.beacon),
        uppies: normalizeUppiesLook(design.uppies),
    };
}

interface SettingsFormProps {
    statusPageId: string;
}

export function SettingsForm({ statusPageId }: SettingsFormProps) {
    const queryClient = useQueryClient();
    const statusPageDomain = useStatusPageDomain();
    const { data: statusPage, isLoading } = useQuery(
        orpc.statusPages.get.queryOptions({
            input: { id: statusPageId },
        }),
    );

    const updateStatusPage = useMutation({
        mutationFn: (data: Parameters<typeof client.statusPages.update>[0]) =>
            client.statusPages.update(data),
        onSuccess: () => {
            toast.success({ title: "Status page updated successfully" });
        },
        onError: (err: Error) => {
            toast.error({ title: err.message });
        },
    });

    const form = useForm<SettingsFormValues>({
        resolver: zodResolver(settingsSchema),
        defaultValues: {
            name: "",
            slug: "",
            logoUrl: "",
            faviconUrl: "",
            websiteUrl: "",
            contactUrl: "",
            themeId: "default",
            theme: "light",
            headerLayout: "vertical",
            barStyle: "normal",
            barDays: "90",
            percentDigits: 2,
            defaultSectionCollapsible: true,
            defaultSectionCollapsed: false,
            customCss: "",
            customDomain: "",
            isPrivate: false,
            password: "",
            linkedStatusPageIds: [],
            beacon: defaultBeaconLook,
            uppies: defaultUppiesLook,
        },
    });
    const defaultSectionCollapsible = useWatch({
        control: form.control,
        name: "defaultSectionCollapsible",
    });
    const selectedThemeId = useWatch({
        control: form.control,
        name: "themeId",
    });
    const themeCapabilities = getStatusPageThemeDefinition(
        normalizeStatusPageThemeId(selectedThemeId),
    ).capabilities;
    const isPrivate = useWatch({ control: form.control, name: "isPrivate" });

    const [faviconOpen, setFaviconOpen] = useState(false);

    useEffect(() => {
        // A background refetch must not wipe unsaved edits.
        if (statusPage && !form.formState.isDirty) {
            form.reset(getSettingsFormValues(statusPage), {
                keepDefaultValues: false,
            });
        }
    }, [statusPage, form]);

    useEffect(() => {
        const currentBarStyle = form.getValues("barStyle");
        if (!themeCapabilities.barStyles.includes(currentBarStyle)) {
            form.setValue("barStyle", themeCapabilities.barStyles[0], {
                shouldDirty: true,
            });
        }
        if (!themeCapabilities.headerLayout) {
            form.setValue("headerLayout", "vertical");
        }
    }, [form, themeCapabilities]);

    const submitSettings = async (data: SettingsFormValues) => {
        if (data.isPrivate && !statusPage?.hasPassword && !data.password) {
            form.setError("password", {
                type: "manual",
                message: "Password is required for private status pages",
            });
            return;
        }

        await updateStatusPage.mutateAsync({
            id: statusPageId,
            name: data.name,
            slug: data.slug,
            domain: data.customDomain || null,
            public: !data.isPrivate,
            password: data.isPrivate ? data.password || undefined : null,
            linkedStatusPageIds: data.linkedStatusPageIds,
            design: {
                themeId: data.themeId,
                logoUrl: data.logoUrl,
                faviconUrl: data.faviconUrl,
                websiteUrl: data.websiteUrl,
                contactUrl: data.contactUrl,
                theme: data.theme,
                headerLayout: data.headerLayout,
                barStyle: data.barStyle,
                barDays: Number(data.barDays) as 30 | 60 | 90,
                percentDigits: data.percentDigits,
                defaultSectionCollapsible: data.defaultSectionCollapsible,
                defaultSectionCollapsed: data.defaultSectionCollapsible
                    ? data.defaultSectionCollapsed
                    : false,
                customCss: data.customCss || "",
                beacon: data.beacon,
                uppies: data.uppies,
            },
        });

        // Clean before the refetch, so the saved page is loaded into the form.
        const latest = form.getValues();
        form.reset({ ...data, password: "" });
        // Put back anything edited while the save was running.
        for (const key of settingsSchema.keyof().options) {
            if (JSON.stringify(latest[key]) !== JSON.stringify(data[key])) {
                form.setValue(key, latest[key], { shouldDirty: true });
            }
        }
        await queryClient.invalidateQueries({
            queryKey: orpc.statusPages.get.queryOptions({
                input: { id: statusPageId },
            }).queryKey,
        });
    };

    const handleDiscard = () => {
        form.reset(getSettingsFormValues(statusPage));
    };

    const handleSaveChanges = () => {
        void form.handleSubmit(submitSettings)();
    };

    if (isLoading) {
        return (
            <div className="flex justify-center p-10">
                <FontAwesomeIcon
                    icon={faSpinner}
                    className="h-8 w-8 animate-spin text-muted-foreground"
                />
            </div>
        );
    }

    const colorThemes = [
        { value: "dark", label: "Dark version" },
        { value: "light", label: "Light version" },
        { value: "system", label: "Auto (match visitor's system)" },
    ];

    const barDayOptions = [
        { value: "90", label: "90 days" },
        { value: "60", label: "60 days" },
        { value: "30", label: "30 days" },
    ];

    const percentDigitsOptions = [
        { value: "2", label: "100.00%" },
        { value: "3", label: "100.000%" },
        { value: "4", label: "100.0000%" },
        { value: "5", label: "100.00000%" },
        { value: "6", label: "100.000000%" },
    ];

    const visibilityOptions = [
        { value: "public", label: "Public" },
        { value: "private", label: "Private" },
    ];

    const optionCardClassName =
        "flex h-full min-h-24 w-full cursor-pointer items-center rounded-lg border-2 border-muted bg-popover p-4 transition-all hover:bg-accent hover:text-accent-foreground";
    const statusPageBaseDomain = getStatusPageBaseDomain(statusPageDomain);
    return (
        <Form {...form}>
            <div
                data-full-width
                className="@container relative min-h-96 flex-1"
            >
                {/* Side by side, this fills what is left of the panel and only the form scrolls, so the preview stays put. */}
                <div className="@5xl:absolute @5xl:inset-x-0 @5xl:top-0 @5xl:-bottom-6 @5xl:grid @5xl:grid-cols-[34rem_minmax(0,1fr)] @7xl:grid-cols-[38rem_minmax(0,1fr)] @5xl:grid-rows-[minmax(0,1fr)] gap-x-8 @5xl:space-y-0 space-y-10">
                    <div className="@container @5xl:col-start-1 @5xl:row-start-1 @5xl:-ms-1 min-w-0 @5xl:overflow-y-auto @5xl:ps-1 @5xl:pe-3 @5xl:pb-16">
                        <form
                            onSubmit={form.handleSubmit(submitSettings)}
                            className="mb-10 space-y-10"
                        >
                            <BasicInformationSection
                                form={form}
                                baseDomain={statusPageBaseDomain}
                            />

                            <Separator />

                            <LinksSection form={form} />

                            <Separator />

                            <LinkedStatusPagesSettings
                                form={form}
                                statusPageId={statusPageId}
                                savedPages={statusPage?.linkedStatusPages ?? []}
                            />

                            <Separator />

                            <PersonalizationSection
                                form={form}
                                statusPage={statusPage}
                                isPrivate={isPrivate}
                                defaultSectionCollapsible={
                                    defaultSectionCollapsible
                                }
                                themeCapabilities={themeCapabilities}
                                faviconOpen={faviconOpen}
                                setFaviconOpen={setFaviconOpen}
                                colorThemes={colorThemes}
                                barDayOptions={barDayOptions}
                                percentDigitsOptions={percentDigitsOptions}
                                visibilityOptions={visibilityOptions}
                                optionCardClassName={optionCardClassName}
                            />

                            <Separator />

                            {selectedThemeId === "beacon" ? (
                                <>
                                    <BeaconLookSection form={form} />
                                    <Separator />
                                </>
                            ) : null}

                            {selectedThemeId === "uppies" ? (
                                <>
                                    <UppiesLookSection form={form} />
                                    <Separator />
                                </>
                            ) : null}

                            <CustomDomainSection
                                form={form}
                                baseDomain={statusPageBaseDomain}
                            />
                        </form>
                    </div>
                    <StatusPagePreview
                        form={form}
                        statusPageId={statusPageId}
                    />
                    {/* Last, so it stays in view over the preview below the form too. Beside it, it shares the form's cell. */}
                    <SaveBar
                        className="@5xl:col-start-1 @5xl:row-start-1 @5xl:me-3 @5xl:self-end"
                        visible={form.formState.isDirty}
                        isPending={updateStatusPage.isPending}
                        onSave={handleSaveChanges}
                        onDiscard={handleDiscard}
                    />
                </div>
            </div>
        </Form>
    );
}

type SettingsOption = { value: string; label: string };
export type SettingsFormApi = ReturnType<typeof useForm<SettingsFormValues>>;

function BasicInformationSection({
    form,
    baseDomain,
}: {
    form: SettingsFormApi;
    baseDomain: string;
}) {
    return (
        <div className="grid @3xl:grid-cols-3 grid-cols-1 gap-x-8 gap-y-5">
            <div className="space-y-2">
                <div className="flex items-center gap-2">
                    <h2 className="font-semibold text-lg leading-none tracking-tight">
                        Basic information
                    </h2>
                </div>
                <p className="text-muted-foreground text-sm">
                    A public status page informs your users about the uptime of
                    your services.
                </p>
            </div>
            <Card className="@3xl:col-span-2">
                <CardContent className="grid gap-6 p-6">
                    <div className="grid gap-6">
                        <FormField
                            control={form.control}
                            name="name"
                            render={({ field }) => (
                                <FormItem className="flex h-full flex-col">
                                    <FormLabel className="flex h-6 items-end pb-1">
                                        Company name *
                                    </FormLabel>
                                    <FormControl>
                                        <Input
                                            placeholder="Acme Inc."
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
                                <FormItem className="flex h-full flex-col">
                                    <FormLabel className="flex h-6 items-end pb-1">
                                        Slug *
                                    </FormLabel>
                                    <FormControl>
                                        <InputGroup>
                                            <InputGroupAddon>
                                                <InputGroupText>
                                                    {baseDomain}/
                                                </InputGroupText>
                                            </InputGroupAddon>
                                            <InputGroupInput
                                                placeholder="acme"
                                                {...field}
                                            />
                                        </InputGroup>
                                    </FormControl>
                                    <FormDescription className="pt-2">
                                        Your status page URL. You can also
                                        configure a custom domain below.
                                    </FormDescription>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                    </div>
                </CardContent>
            </Card>
        </div>
    );
}

function LinksSection({ form }: { form: SettingsFormApi }) {
    return (
        <div className="grid @3xl:grid-cols-3 grid-cols-1 gap-x-8 gap-y-5">
            <div className="space-y-2">
                <h2 className="font-semibold text-lg leading-none tracking-tight">
                    Links & URLs
                </h2>
                <p className="text-muted-foreground text-sm">
                    Where should we point your users when they want to visit
                    your website?
                </p>
            </div>
            <Card className="@3xl:col-span-2">
                <CardContent className="grid gap-6 p-6">
                    <div className="grid @xl:grid-cols-2 grid-cols-1 gap-6">
                        <FormField
                            control={form.control}
                            name="websiteUrl"
                            render={({ field }) => (
                                <FormItem className="flex h-full flex-col">
                                    <FormLabel className="flex h-11 items-end pb-1">
                                        What URL should your logo point to?
                                    </FormLabel>
                                    <FormControl>
                                        <Input
                                            placeholder="https://example.com"
                                            {...field}
                                        />
                                    </FormControl>
                                    <FormDescription className="pt-1">
                                        What&apos;s your company&apos;s
                                        homepage?
                                    </FormDescription>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                        <FormField
                            control={form.control}
                            name="contactUrl"
                            render={({ field }) => (
                                <FormItem className="flex h-full flex-col">
                                    <FormLabel className="flex h-11 items-end pb-1">
                                        Get in touch URL
                                    </FormLabel>
                                    <div className="relative">
                                        <Input
                                            placeholder="mailto:support@example.com"
                                            {...field}
                                        />
                                        <div className="absolute top-2.5 right-3 text-muted-foreground">
                                            <FontAwesomeIcon
                                                icon={faUpRightFromSquare}
                                                className="h-4 w-4"
                                            />
                                        </div>
                                    </div>
                                    <FormDescription className="pt-1">
                                        You can use mailto:support@example.com.
                                        Leave blank for no &apos;Get in
                                        touch&apos; button.
                                    </FormDescription>
                                    <FormMessage />
                                </FormItem>
                            )}
                        />
                    </div>
                </CardContent>
            </Card>
        </div>
    );
}

interface LinkableStatusPage {
    id: string;
    name: string;
}

function LinkedStatusPagesSettings({
    form,
    statusPageId,
    savedPages,
}: {
    form: SettingsFormApi;
    statusPageId: string;
    savedPages: LinkableStatusPage[];
}) {
    const [query, setQuery] = useState("");
    const [pickedPages, setPickedPages] = useState<LinkableStatusPage[]>([]);
    // Searched on the server so every page in the organization can be found
    const { data } = useQuery({
        ...orpc.statusPages.list.queryOptions({
            input: { q: query.trim() || undefined, limit: 50 },
        }),
        placeholderData: keepPreviousData,
    });
    const linkablePages: LinkableStatusPage[] = (data?.items ?? []).filter(
        (page) => page.id !== statusPageId,
    );
    // Selected pages keep their names even when the current search leaves them out
    const pagesById = new Map(
        [...savedPages, ...pickedPages, ...linkablePages].map((page) => [
            page.id,
            page,
        ]),
    );

    return (
        <div className="grid @3xl:grid-cols-3 grid-cols-1 gap-x-8 gap-y-5">
            <div className="space-y-2">
                <h2 className="font-semibold text-lg leading-none tracking-tight">
                    Linked status pages
                </h2>
                <p className="text-muted-foreground text-sm">
                    Show other status pages from your organization, with their
                    live status, at the bottom of this page.
                </p>
            </div>
            <Card className="@3xl:col-span-2">
                <CardContent className="grid gap-6 p-6">
                    <FormField
                        control={form.control}
                        name="linkedStatusPageIds"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel>Status pages</FormLabel>
                                <FormControl>
                                    <Combobox
                                        items={linkablePages}
                                        // Keeps the saved order, which is the order shown on the page
                                        value={field.value.flatMap((id) => {
                                            const page = pagesById.get(id);
                                            return page ? [page] : [];
                                        })}
                                        onValueChange={(
                                            pages: LinkableStatusPage[],
                                        ) => {
                                            setPickedPages((previous) => [
                                                ...previous,
                                                ...pages,
                                            ]);
                                            field.onChange(
                                                pages.map((page) => page.id),
                                            );
                                        }}
                                        onInputValueChange={setQuery}
                                        multiple
                                    >
                                        <ComboboxChips>
                                            <ComboboxValue>
                                                {(
                                                    value: LinkableStatusPage[],
                                                ) => (
                                                    <>
                                                        {value?.map((page) => (
                                                            <ComboboxChip
                                                                key={page.id}
                                                                aria-label={
                                                                    page.name
                                                                }
                                                            >
                                                                {page.name}
                                                            </ComboboxChip>
                                                        ))}
                                                        <ComboboxChipsInput
                                                            aria-label="Select status pages to link"
                                                            placeholder={
                                                                value?.length
                                                                    ? undefined
                                                                    : "No linked pages"
                                                            }
                                                        />
                                                    </>
                                                )}
                                            </ComboboxValue>
                                        </ComboboxChips>
                                        <ComboboxPopup>
                                            <ComboboxEmpty>
                                                No other status pages.
                                            </ComboboxEmpty>
                                            <ComboboxList>
                                                {(page: LinkableStatusPage) => (
                                                    <ComboboxItem
                                                        key={page.id}
                                                        value={page}
                                                    >
                                                        {page.name}
                                                    </ComboboxItem>
                                                )}
                                            </ComboboxList>
                                        </ComboboxPopup>
                                    </Combobox>
                                </FormControl>
                                <FormDescription>
                                    Pages appear in the order you add them, up
                                    to {MAX_LINKED_STATUS_PAGES}.
                                    Password-protected pages are shown without
                                    their status.
                                </FormDescription>
                                <FormMessage />
                            </FormItem>
                        )}
                    />
                </CardContent>
            </Card>
        </div>
    );
}

function PersonalizationSection({
    form,
    statusPage,
    isPrivate,
    defaultSectionCollapsible,
    themeCapabilities,
    faviconOpen,
    setFaviconOpen,
    colorThemes,
    barDayOptions,
    percentDigitsOptions,
    visibilityOptions,
    optionCardClassName,
}: {
    form: SettingsFormApi;
    statusPage: any;
    isPrivate: boolean;
    defaultSectionCollapsible: boolean;
    themeCapabilities: StatusPageThemeCapabilities;
    faviconOpen: boolean;
    setFaviconOpen: (open: boolean) => void;
    colorThemes: SettingsOption[];
    barDayOptions: SettingsOption[];
    percentDigitsOptions: SettingsOption[];
    visibilityOptions: SettingsOption[];
    optionCardClassName: string;
}) {
    return (
        <div className="grid @3xl:grid-cols-3 grid-cols-1 gap-x-8 gap-y-5">
            <div className="space-y-2">
                <h2 className="font-semibold text-lg leading-none tracking-tight">
                    Personalization
                </h2>
                <p className="text-muted-foreground text-sm">
                    Upload your logo to personalize the look & feel of your
                    status page.
                </p>
                <p className="pt-2 text-muted-foreground text-sm">
                    Use modern look for refreshed design with latest features
                    like dark theme, translations, and custom favicon.
                </p>
            </div>
            <Card className="@3xl:col-span-2">
                <CardContent className="grid gap-6 p-6">
                    <ThemeSelectionFields
                        form={form}
                        colorThemes={colorThemes}
                    />
                    <StatusBehaviorFields
                        form={form}
                        statusPage={statusPage}
                        isPrivate={isPrivate}
                        defaultSectionCollapsible={defaultSectionCollapsible}
                        visibilityOptions={visibilityOptions}
                        barDayOptions={barDayOptions}
                        percentDigitsOptions={percentDigitsOptions}
                    />
                    <LayoutAndUptimeFields
                        form={form}
                        optionCardClassName={optionCardClassName}
                        capabilities={themeCapabilities}
                    />
                    <BrandingFields
                        form={form}
                        faviconOpen={faviconOpen}
                        setFaviconOpen={setFaviconOpen}
                    />
                </CardContent>
            </Card>
        </div>
    );
}

const themeOptions = statusPageThemes.map((theme) => ({
    value: theme.id,
    label: `${theme.name} - ${theme.description}`,
    legacy: theme.legacy,
}));

const themeGroups = [
    {
        label: "Current",
        options: themeOptions.filter((theme) => !theme.legacy),
    },
    {
        label: "Legacy",
        options: themeOptions.filter((theme) => theme.legacy),
    },
];

function ThemeSelectionFields({
    form,
    colorThemes,
}: {
    form: SettingsFormApi;
    colorThemes: SettingsOption[];
}) {
    return (
        <div className="grid @xl:grid-cols-2 grid-cols-1 gap-6">
            <FormField
                control={form.control}
                name="themeId"
                render={({ field }) => (
                    <FormItem className="flex h-full flex-col">
                        <FormLabel className="flex h-6 items-end pb-1">
                            Page theme
                        </FormLabel>
                        <Select
                            onValueChange={field.onChange}
                            value={field.value}
                            aria-label="Select theme"
                            items={themeOptions}
                        >
                            <SelectTrigger>
                                <SelectValue>
                                    {
                                        themeOptions.find(
                                            (option) =>
                                                option.value === field.value,
                                        )?.label
                                    }
                                </SelectValue>
                            </SelectTrigger>
                            <SelectPopup>
                                {themeGroups.map((group) => (
                                    <SelectGroup key={group.label}>
                                        <SelectGroupLabel>
                                            {group.label}
                                        </SelectGroupLabel>
                                        {group.options.map((theme) => (
                                            <SelectItem
                                                key={theme.value}
                                                value={theme.value}
                                            >
                                                {theme.label}
                                            </SelectItem>
                                        ))}
                                    </SelectGroup>
                                ))}
                            </SelectPopup>
                        </Select>
                        <FormDescription className="pt-2">
                            Legacy themes keep working, but new options only
                            come to the current one
                        </FormDescription>
                        <FormMessage />
                    </FormItem>
                )}
            />

            <FormField
                control={form.control}
                name="theme"
                render={({ field }) => (
                    <FormItem className="flex h-full flex-col">
                        <FormLabel className="flex h-6 items-end pb-1">
                            Color theme
                        </FormLabel>
                        <Select
                            onValueChange={field.onChange}
                            value={field.value}
                            items={colorThemes}
                        >
                            <SelectTrigger>
                                <SelectValue>
                                    {
                                        colorThemes.find(
                                            (option) =>
                                                option.value === field.value,
                                        )?.label
                                    }
                                </SelectValue>
                            </SelectTrigger>
                            <SelectPopup>
                                {colorThemes.map(({ label, value }) => (
                                    <SelectItem key={value} value={value}>
                                        {label}
                                    </SelectItem>
                                ))}
                            </SelectPopup>
                        </Select>
                        <FormMessage />
                    </FormItem>
                )}
            />
        </div>
    );
}

function StatusBehaviorFields({
    form,
    statusPage,
    isPrivate,
    defaultSectionCollapsible,
    visibilityOptions,
    barDayOptions,
    percentDigitsOptions,
}: {
    form: SettingsFormApi;
    statusPage: any;
    isPrivate: boolean;
    defaultSectionCollapsible: boolean;
    visibilityOptions: SettingsOption[];
    barDayOptions: SettingsOption[];
    percentDigitsOptions: SettingsOption[];
}) {
    return (
        <>
            <div className="grid @xl:grid-cols-2 grid-cols-1 gap-6">
                <FormField
                    control={form.control}
                    name="isPrivate"
                    render={({ field }) => (
                        <FormItem className="flex h-full flex-col">
                            <FormLabel className="flex h-6 items-end pb-1">
                                Status page visibility
                            </FormLabel>
                            <Select
                                onValueChange={(val) =>
                                    field.onChange(val === "private")
                                }
                                value={field.value ? "private" : "public"}
                                items={visibilityOptions}
                            >
                                <SelectTrigger>
                                    <SelectValue>
                                        {
                                            visibilityOptions.find(
                                                (option) =>
                                                    option.value ===
                                                    (field.value
                                                        ? "private"
                                                        : "public"),
                                            )?.label
                                        }
                                    </SelectValue>
                                </SelectTrigger>
                                <SelectPopup>
                                    {visibilityOptions.map(
                                        ({ label, value }) => (
                                            <SelectItem
                                                key={value}
                                                value={value}
                                            >
                                                {label}
                                            </SelectItem>
                                        ),
                                    )}
                                </SelectPopup>
                            </Select>
                            <FormDescription className="pt-2">
                                Choose whether everyone should be able to access
                                the status page
                            </FormDescription>
                            <FormMessage />
                        </FormItem>
                    )}
                />
                <FormField
                    control={form.control}
                    name="barDays"
                    render={({ field }) => (
                        <FormItem className="flex h-full flex-col">
                            <FormLabel className="flex h-6 items-end pb-1">
                                Uptime bar range
                            </FormLabel>
                            <Select
                                onValueChange={field.onChange}
                                value={field.value}
                                items={barDayOptions}
                            >
                                <SelectTrigger>
                                    <SelectValue>
                                        {
                                            barDayOptions.find(
                                                (option) =>
                                                    option.value ===
                                                    field.value,
                                            )?.label
                                        }
                                    </SelectValue>
                                </SelectTrigger>
                                <SelectPopup>
                                    {barDayOptions.map(({ label, value }) => (
                                        <SelectItem key={value} value={value}>
                                            {label}
                                        </SelectItem>
                                    ))}
                                </SelectPopup>
                            </Select>
                            <FormDescription className="pt-2">
                                Choose how many days of uptime history to show
                                in the status bars
                            </FormDescription>
                            <FormMessage />
                        </FormItem>
                    )}
                />
                <FormField
                    control={form.control}
                    name="percentDigits"
                    render={({ field }) => (
                        <FormItem className="flex h-full flex-col">
                            <FormLabel className="flex h-6 items-end pb-1">
                                Uptime percentage precision
                            </FormLabel>
                            <Select
                                onValueChange={(value) =>
                                    field.onChange(Number(value))
                                }
                                value={String(field.value ?? 2)}
                                items={percentDigitsOptions}
                            >
                                <SelectTrigger>
                                    <SelectValue>
                                        {
                                            percentDigitsOptions.find(
                                                (option) =>
                                                    option.value ===
                                                    String(field.value ?? 2),
                                            )?.label
                                        }
                                    </SelectValue>
                                </SelectTrigger>
                                <SelectPopup>
                                    {percentDigitsOptions.map(
                                        ({ label, value }) => (
                                            <SelectItem
                                                key={value}
                                                value={value}
                                            >
                                                {label}
                                            </SelectItem>
                                        ),
                                    )}
                                </SelectPopup>
                            </Select>
                            <FormDescription className="pt-2">
                                Choose how many decimal places to show for
                                uptime percentages
                            </FormDescription>
                            <FormMessage />
                        </FormItem>
                    )}
                />
            </div>

            <div className="grid @xl:grid-cols-2 grid-cols-1 gap-4">
                <FormField
                    control={form.control}
                    name="defaultSectionCollapsible"
                    render={({ field }) => (
                        <FormItem className="flex flex-row items-center justify-between rounded-lg bg-muted/50 p-4">
                            <div className="space-y-0.5">
                                <FormLabel className="text-base">
                                    Sections are collapsible by default
                                </FormLabel>
                                <FormDescription>
                                    Status page sections can be expanded and
                                    collapsed by visitors unless a section
                                    overrides it.
                                </FormDescription>
                            </div>
                            <FormControl>
                                <Switch
                                    checked={field.value}
                                    onCheckedChange={(checked) => {
                                        field.onChange(checked);
                                        if (!checked) {
                                            form.setValue(
                                                "defaultSectionCollapsed",
                                                false,
                                            );
                                        }
                                    }}
                                />
                            </FormControl>
                        </FormItem>
                    )}
                />
                <FormField
                    control={form.control}
                    name="defaultSectionCollapsed"
                    render={({ field }) => (
                        <FormItem className="flex flex-row items-center justify-between rounded-lg bg-muted/50 p-4">
                            <div className="space-y-0.5">
                                <FormLabel className="text-base">
                                    Start new sections collapsed
                                </FormLabel>
                                <FormDescription>
                                    New collapsible sections hide their services
                                    until a visitor opens them.
                                </FormDescription>
                            </div>
                            <FormControl>
                                <Switch
                                    checked={field.value}
                                    disabled={!defaultSectionCollapsible}
                                    onCheckedChange={field.onChange}
                                />
                            </FormControl>
                        </FormItem>
                    )}
                />
            </div>

            {isPrivate && (
                <FormField
                    control={form.control}
                    name="password"
                    render={({ field }) => (
                        <FormItem>
                            <FormLabel>Password</FormLabel>
                            <FormControl>
                                <Input
                                    type="password"
                                    placeholder={
                                        statusPage?.hasPassword
                                            ? "Leave empty to keep existing password"
                                            : "Enter a password"
                                    }
                                    {...field}
                                />
                            </FormControl>
                            <FormDescription>
                                {statusPage?.hasPassword ? (
                                    <span className="text-green-600 dark:text-green-400">
                                        Password is currently set.{" "}
                                    </span>
                                ) : null}
                                Visitors will need to enter this password to
                                view your status page.
                            </FormDescription>
                            <FormMessage />
                        </FormItem>
                    )}
                />
            )}
        </>
    );
}

function LayoutAndUptimeFields({
    form,
    optionCardClassName,
    capabilities,
}: {
    form: SettingsFormApi;
    optionCardClassName: string;
    capabilities: StatusPageThemeCapabilities;
}) {
    return (
        <>
            {capabilities.headerLayout ? (
                <FormField
                    control={form.control}
                    name="headerLayout"
                    render={({ field }) => (
                        <FormItem className="space-y-3">
                            <FormLabel>Page design</FormLabel>
                            <FormControl>
                                <RadioGroup
                                    onValueChange={field.onChange}
                                    value={field.value}
                                    className="grid auto-rows-fr @xl:grid-cols-2 grid-cols-1 gap-4"
                                >
                                    <FormItem className="h-full">
                                        <FormLabel className="pb-2 [&:has([data-state=checked])>div]:border-primary">
                                            <FormControl>
                                                <RadioGroupItem
                                                    value="vertical"
                                                    className="sr-only"
                                                />
                                            </FormControl>
                                            <div
                                                className={optionCardClassName}
                                            >
                                                <div className="flex items-center gap-4">
                                                    <div className="flex h-10 w-16 items-center justify-center rounded bg-muted/20">
                                                        <FontAwesomeIcon
                                                            icon={faList}
                                                            className="h-5 w-5 text-muted-foreground/50"
                                                        />
                                                    </div>
                                                    <div className="space-y-1">
                                                        <div className="font-medium leading-none">
                                                            List layout
                                                        </div>
                                                        <div className="text-muted-foreground text-xs">
                                                            Standard vertical
                                                            list view of your
                                                            services
                                                        </div>
                                                    </div>
                                                    <div
                                                        className={`ml-auto h-4 w-4 rounded-full border border-primary ${
                                                            field.value ===
                                                            "vertical"
                                                                ? "bg-primary"
                                                                : "opacity-0"
                                                        }`}
                                                    />
                                                </div>
                                            </div>
                                        </FormLabel>
                                    </FormItem>
                                    <FormItem className="h-full">
                                        <FormLabel className="group [&:has([data-state=checked])>div]:border-primary">
                                            <FormControl>
                                                <RadioGroupItem
                                                    value="horizontal"
                                                    className="sr-only"
                                                />
                                            </FormControl>
                                            <div
                                                className={optionCardClassName}
                                            >
                                                <div className="flex items-center gap-4">
                                                    <div className="flex h-10 w-16 items-center justify-center rounded bg-muted/20">
                                                        <FontAwesomeIcon
                                                            icon={faGrip}
                                                            className="h-5 w-5 text-muted-foreground/50"
                                                        />
                                                    </div>
                                                    <div className="space-y-1">
                                                        <div className="font-medium leading-none">
                                                            Grid layout
                                                        </div>
                                                        <div className="text-muted-foreground text-xs">
                                                            Grid view to show
                                                            more services at
                                                            once
                                                        </div>
                                                    </div>
                                                    <div
                                                        className={`ml-auto h-4 w-4 rounded-full border border-primary ${
                                                            field.value ===
                                                            "horizontal"
                                                                ? "bg-primary"
                                                                : "opacity-0"
                                                        }`}
                                                    />
                                                </div>
                                            </div>
                                        </FormLabel>
                                    </FormItem>
                                </RadioGroup>
                            </FormControl>
                            <FormMessage />
                        </FormItem>
                    )}
                />
            ) : null}

            <FormField
                control={form.control}
                name="barStyle"
                render={({ field }) => (
                    <FormItem className="h-full w-full space-y-3">
                        <FormLabel>Uptime bar style</FormLabel>
                        <FormControl>
                            <RadioGroup
                                onValueChange={field.onChange}
                                value={field.value}
                                className="grid auto-rows-fr @xl:grid-cols-2 grid-cols-1 gap-4"
                            >
                                {capabilities.barStyles.includes("normal") ? (
                                    <FormItem className="h-full w-full">
                                        <FormLabel className="flex h-full w-full cursor-pointer [&:has([data-state=checked])>div]:border-primary">
                                            <FormControl>
                                                <RadioGroupItem
                                                    value="normal"
                                                    className="sr-only"
                                                />
                                            </FormControl>
                                            <div
                                                className={`${optionCardClassName} flex h-full w-full items-center`}
                                            >
                                                <div className="flex w-full items-center gap-4">
                                                    <div className="flex h-10 w-16 flex-col justify-center gap-0.5 rounded bg-muted/20 px-2">
                                                        <div className="h-1.5 w-full rounded-sm bg-green-500/70" />
                                                        <div className="h-1.5 w-full rounded-sm bg-green-500/70" />
                                                        <div className="h-1.5 w-full rounded-sm bg-green-500/70" />
                                                    </div>
                                                    <div className="space-y-1">
                                                        <div className="font-medium leading-none">
                                                            Normal
                                                        </div>
                                                        <div className="text-muted-foreground text-xs">
                                                            Single color per day
                                                        </div>
                                                    </div>
                                                    <div
                                                        className={`ml-auto h-4 w-4 rounded-full border border-primary ${
                                                            field.value ===
                                                            "normal"
                                                                ? "bg-primary"
                                                                : "opacity-0"
                                                        }`}
                                                    />
                                                </div>
                                            </div>
                                        </FormLabel>
                                    </FormItem>
                                ) : null}

                                {capabilities.barStyles.includes("length") ? (
                                    <FormItem className="h-full w-full">
                                        <FormLabel className="flex h-full w-full cursor-pointer [&:has([data-state=checked])>div]:border-primary">
                                            <FormControl>
                                                <RadioGroupItem
                                                    value="length"
                                                    className="sr-only"
                                                />
                                            </FormControl>
                                            <div
                                                className={`${optionCardClassName} flex h-full w-full items-center`}
                                            >
                                                <div className="flex w-full items-center gap-4">
                                                    <div className="flex h-10 w-16 flex-col justify-center rounded bg-muted/20 px-2">
                                                        <div className="h-2 w-full rounded-t-sm bg-green-500/70" />
                                                        <div className="h-1 w-full bg-yellow-500/70" />
                                                        <div className="h-1 w-full rounded-b-sm bg-red-500/70" />
                                                    </div>
                                                    <div className="space-y-1">
                                                        <div className="font-medium leading-none">
                                                            Length
                                                        </div>
                                                        <div className="text-muted-foreground text-xs">
                                                            Shows downtime
                                                            breakdown
                                                        </div>
                                                    </div>
                                                    <div
                                                        className={`ml-auto h-4 w-4 rounded-full border border-primary ${
                                                            field.value ===
                                                            "length"
                                                                ? "bg-primary"
                                                                : "opacity-0"
                                                        }`}
                                                    />
                                                </div>
                                            </div>
                                        </FormLabel>
                                    </FormItem>
                                ) : null}

                                {capabilities.barStyles.includes("signal") ? (
                                    <FormItem className="h-full w-full">
                                        <FormLabel className="flex h-full w-full cursor-pointer [&:has([data-state=checked])>div]:border-primary">
                                            <FormControl>
                                                <RadioGroupItem
                                                    value="signal"
                                                    className="sr-only"
                                                />
                                            </FormControl>
                                            <div
                                                className={`${optionCardClassName} flex h-full w-full items-center`}
                                            >
                                                <div className="flex w-full items-center gap-4">
                                                    <SignalUptimePreview />
                                                    <div className="space-y-1">
                                                        <div className="font-medium leading-none">
                                                            Signal
                                                        </div>
                                                        <div className="text-muted-foreground text-xs">
                                                            Connected segments
                                                            for matching runs
                                                        </div>
                                                    </div>
                                                    <div
                                                        className={`ml-auto h-4 w-4 rounded-full border border-primary ${
                                                            field.value ===
                                                            "signal"
                                                                ? "bg-primary"
                                                                : "opacity-0"
                                                        }`}
                                                    />
                                                </div>
                                            </div>
                                        </FormLabel>
                                    </FormItem>
                                ) : null}
                            </RadioGroup>
                        </FormControl>
                        <FormMessage />
                    </FormItem>
                )}
            />
        </>
    );
}

function BrandingFields({
    form,
    faviconOpen,
    setFaviconOpen,
}: {
    form: SettingsFormApi;
    faviconOpen: boolean;
    setFaviconOpen: (open: boolean) => void;
}) {
    return (
        <>
            <FormField
                control={form.control}
                name="logoUrl"
                render={({ field }) => (
                    <FormItem>
                        <FormLabel>Logo URL</FormLabel>
                        <div className="flex items-center gap-4 rounded-lg border bg-card p-4">
                            {field.value ? (
                                <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-md border bg-muted">
                                    <Image
                                        src={field.value}
                                        alt="Logo preview"
                                        fill
                                        sizes="48px"
                                        unoptimized
                                        className="object-contain p-1"
                                    />
                                </div>
                            ) : (
                                <div className="flex h-12 w-12 items-center justify-center rounded-md border bg-muted">
                                    <FontAwesomeIcon
                                        icon={faImage}
                                        className="h-6 w-6 text-muted-foreground"
                                    />
                                </div>
                            )}
                            <div className="flex-1 space-y-2">
                                <Input placeholder="https://..." {...field} />
                                <p className="text-muted-foreground text-xs">
                                    Enter a direct link to your logo image (PNG,
                                    JPG, SVG).
                                </p>
                            </div>
                        </div>
                    </FormItem>
                )}
            />

            <Collapsible open={faviconOpen} onOpenChange={setFaviconOpen}>
                <CollapsibleTrigger
                    render={
                        <Button
                            variant="ghost"
                            className="flex w-full items-center justify-between p-0 hover:bg-transparent"
                            type="button"
                        >
                            <span className="text-muted-foreground text-sm">
                                Custom Favicon (Optional)
                            </span>
                            <FontAwesomeIcon
                                icon={faChevronDown}
                                className={cn(
                                    "h-4 w-4 text-muted-foreground transition-transform duration-200",
                                    faviconOpen && "rotate-180",
                                )}
                            />
                        </Button>
                    }
                />
                <CollapsibleContent className="mt-4">
                    <FormField
                        control={form.control}
                        name="faviconUrl"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel>Favicon URL</FormLabel>
                                <div className="flex items-center gap-4 rounded-lg border bg-card p-4">
                                    {field.value ? (
                                        <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-md border bg-muted">
                                            <Image
                                                src={field.value}
                                                alt="Favicon preview"
                                                fill
                                                sizes="48px"
                                                unoptimized
                                                className="object-contain p-1"
                                            />
                                        </div>
                                    ) : (
                                        <div className="flex h-12 w-12 items-center justify-center rounded-md border bg-muted">
                                            <FontAwesomeIcon
                                                icon={faImage}
                                                className="h-6 w-6 text-muted-foreground"
                                            />
                                        </div>
                                    )}
                                    <div className="flex-1 space-y-2">
                                        <Input
                                            placeholder="https://..."
                                            {...field}
                                        />
                                        <p className="text-muted-foreground text-xs">
                                            Custom favicon for browser tabs. If
                                            not set, your logo will be used as
                                            the favicon.
                                        </p>
                                    </div>
                                </div>
                            </FormItem>
                        )}
                    />
                </CollapsibleContent>
            </Collapsible>

            <FormField
                control={form.control}
                name="customCss"
                render={({ field }) => (
                    <FormItem>
                        <FormLabel>Custom CSS</FormLabel>
                        <FormControl>
                            <Textarea
                                placeholder={
                                    ":root {\n  --status-page-accent: #2563eb;\n}\n\n.status-page-header {\n  border-radius: 0;\n}"
                                }
                                spellCheck={false}
                                className="min-h-56 font-mono text-xs leading-5"
                                {...field}
                            />
                        </FormControl>
                        <FormMessage />
                    </FormItem>
                )}
            />
        </>
    );
}

function CustomDomainSection({
    form,
    baseDomain,
}: {
    form: SettingsFormApi;
    baseDomain: string;
}) {
    return (
        <div className="grid @3xl:grid-cols-3 grid-cols-1 gap-x-8 gap-y-5">
            <div className="space-y-2">
                <h2 className="font-semibold text-lg leading-none tracking-tight">
                    Custom domain
                </h2>
                <p className="text-muted-foreground text-sm">
                    Use your own domain for this status page. Point it at{" "}
                    {baseDomain} and keep the original Host header preserved
                    through your proxy.
                </p>
            </div>
            <Card className="@3xl:col-span-2">
                <CardContent className="grid gap-6 p-6">
                    <FormField
                        control={form.control}
                        name="customDomain"
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel>Custom domain</FormLabel>
                                <div className="flex gap-2">
                                    <FormControl>
                                        <Input
                                            placeholder="status.example.com"
                                            {...field}
                                        />
                                    </FormControl>
                                </div>
                                <FormDescription>
                                    Create a CNAME record to your uptimekit
                                    instance and a reverse proxy pointing to the
                                    same address as uptimekit dashboard itself.
                                    This works by using the HOST header
                                </FormDescription>
                                <FormMessage />
                            </FormItem>
                        )}
                    />
                </CardContent>
            </Card>
        </div>
    );
}

function SignalUptimePreview() {
    return (
        <div className="flex h-10 w-16 items-center rounded bg-muted/20 px-2">
            <div className="flex h-1.5 w-full items-center gap-px">
                <div className="h-1.5 flex-8 rounded-full bg-green-500/80" />
                <div className="h-1.5 flex-1 rounded-full bg-red-500/80" />
                <div className="h-1.5 flex-4 rounded-full bg-green-500/80" />
                <div className="h-1.5 flex-1 rounded-full bg-yellow-500/80" />
                <div className="h-1.5 flex-2 rounded-full bg-green-500/80" />
            </div>
        </div>
    );
}
