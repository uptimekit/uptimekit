"use client";

import {
    beaconBackdrops,
    beaconLookSchema,
    uppiesAccentSwatches,
    uppiesAnnouncementColors,
    uppiesCorners,
    uppiesFonts,
    uppiesSurfaces,
} from "@uptimekit/config/status-page-themes";
import type { ReactNode } from "react";
import { Card, CardContent } from "@/components/ui/card";
import {
    FormControl,
    FormDescription,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
    Select,
    SelectItem,
    SelectPopup,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { SettingsFormApi } from "./settings-form";

type LookPrefix = "beacon" | "uppies";

type LookChoiceName =
    | "beacon.backdrop"
    | "uppies.surface"
    | `${LookPrefix}.${"corners" | "font" | "announcementColor"}`;

type LookSwitchName =
    | "beacon.showUptime"
    | "beacon.showPastIncidents"
    | "uppies.showStatusIcon";

function LookSelect({
    form,
    name,
    label,
    choices,
}: {
    form: SettingsFormApi;
    name: LookChoiceName;
    label: string;
    choices: readonly string[];
}) {
    const items = choices.map((value) => ({ value, label: value }));

    return (
        <FormField
            control={form.control}
            name={name}
            render={({ field }) => (
                <FormItem>
                    <FormLabel>{label}</FormLabel>
                    <Select
                        aria-label={label}
                        onValueChange={field.onChange}
                        value={field.value}
                        items={items}
                    >
                        <SelectTrigger>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectPopup>
                            {items.map(({ label, value }) => (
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
    );
}

function LookSwitch({
    form,
    name,
    label,
    description,
}: {
    form: SettingsFormApi;
    name: LookSwitchName;
    label: string;
    description: string;
}) {
    return (
        <FormField
            control={form.control}
            name={name}
            render={({ field }) => (
                <FormItem className="flex flex-row items-center justify-between rounded-lg bg-muted/50 p-4">
                    <div className="space-y-0.5">
                        <FormLabel className="text-base">{label}</FormLabel>
                        <FormDescription>{description}</FormDescription>
                    </div>
                    <FormControl>
                        <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                        />
                    </FormControl>
                </FormItem>
            )}
        />
    );
}

function AccentHueField({
    form,
    prefix,
    description,
}: {
    form: SettingsFormApi;
    prefix: LookPrefix;
    description: string;
}) {
    return (
        <FormField
            control={form.control}
            name={`${prefix}.accentHue`}
            render={({ field }) => (
                <FormItem>
                    <FormLabel>Accent color</FormLabel>
                    <div className="flex flex-wrap items-center gap-2">
                        {prefix === "beacon" ? (
                            <button
                                type="button"
                                aria-label="Black and white"
                                aria-pressed={field.value === null}
                                onClick={() => field.onChange(null)}
                                className={cn(
                                    "size-7 rounded-full border-2 border-transparent bg-foreground transition-transform hover:scale-110",
                                    field.value === null &&
                                        "border-foreground ring-2 ring-background ring-inset",
                                )}
                            />
                        ) : null}
                        {uppiesAccentSwatches.map((hue) => (
                            <button
                                key={hue}
                                type="button"
                                aria-label={`Hue ${hue}`}
                                aria-pressed={field.value === hue}
                                onClick={() => field.onChange(hue)}
                                className={cn(
                                    "size-7 rounded-full border-2 border-transparent transition-transform hover:scale-110",
                                    field.value === hue &&
                                        "border-foreground ring-2 ring-background ring-inset",
                                )}
                                style={{
                                    background: `oklch(0.6 0.12 ${hue})`,
                                }}
                            />
                        ))}
                        <FormControl>
                            <Input
                                type="number"
                                min={0}
                                max={360}
                                className="w-24"
                                aria-label="Custom hue"
                                placeholder="Hue"
                                value={field.value ?? ""}
                                onChange={(event) =>
                                    field.onChange(
                                        prefix === "beacon" &&
                                            event.target.value === ""
                                            ? null
                                            : Number(event.target.value),
                                    )
                                }
                            />
                        </FormControl>
                    </div>
                    <FormDescription>{description}</FormDescription>
                    <FormMessage />
                </FormItem>
            )}
        />
    );
}

/** The words around the page, the same for every theme with a look. */
function LookTextFields({
    form,
    prefix,
}: {
    form: SettingsFormApi;
    prefix: LookPrefix;
}) {
    return (
        <>
            <FormField
                control={form.control}
                name={`${prefix}.tagline`}
                render={({ field }) => (
                    <FormItem>
                        <FormLabel>Tagline</FormLabel>
                        <FormControl>
                            <Input
                                maxLength={200}
                                placeholder="the status of everything we run"
                                {...field}
                            />
                        </FormControl>
                        <FormDescription>
                            A line under the status banner.
                        </FormDescription>
                        <FormMessage />
                    </FormItem>
                )}
            />
            <FormField
                control={form.control}
                name={`${prefix}.navLinks`}
                render={({ field }) => (
                    <FormItem>
                        <FormLabel>Top bar links</FormLabel>
                        <FormControl>
                            <Textarea
                                rows={3}
                                maxLength={2000}
                                spellCheck={false}
                                placeholder="docs | https://docs.example.com"
                                className="font-mono text-xs"
                                {...field}
                            />
                        </FormControl>
                        <FormDescription>
                            One per line, written as: label |
                            https://example.com. Up to 6.
                        </FormDescription>
                        <FormMessage />
                    </FormItem>
                )}
            />
            <div className="grid @3xl:grid-cols-3 grid-cols-1 gap-6">
                <div className="@3xl:col-span-2">
                    <FormField
                        control={form.control}
                        name={`${prefix}.announcement`}
                        render={({ field }) => (
                            <FormItem>
                                <FormLabel>Announcement</FormLabel>
                                <FormControl>
                                    <Textarea
                                        rows={2}
                                        maxLength={1000}
                                        placeholder="A plain text notice at the top of the page"
                                        {...field}
                                    />
                                </FormControl>
                                <FormMessage />
                            </FormItem>
                        )}
                    />
                </div>
                <LookSelect
                    form={form}
                    name={`${prefix}.announcementColor`}
                    label="Announcement color"
                    choices={uppiesAnnouncementColors}
                />
            </div>
            <FormField
                control={form.control}
                name={`${prefix}.footerText`}
                render={({ field }) => (
                    <FormItem>
                        <FormLabel>Footer text</FormLabel>
                        <FormControl>
                            <Input maxLength={500} {...field} />
                        </FormControl>
                        <FormMessage />
                    </FormItem>
                )}
            />
        </>
    );
}

function LookSection({
    title,
    description,
    children,
}: {
    title: string;
    description: ReactNode;
    children: ReactNode;
}) {
    return (
        <div className="grid @3xl:grid-cols-3 grid-cols-1 gap-x-8 gap-y-5">
            <div className="space-y-2">
                <h2 className="font-semibold text-lg leading-none tracking-tight">
                    {title}
                </h2>
                <p className="text-muted-foreground text-sm">{description}</p>
            </div>
            <Card className="@3xl:col-span-2">
                <CardContent className="grid gap-6 p-6">{children}</CardContent>
            </Card>
        </div>
    );
}

export function BeaconLookSection({ form }: { form: SettingsFormApi }) {
    return (
        <LookSection
            title="Look"
            description="Your colors, your type, and what the page shows."
        >
            <AccentHueField
                form={form}
                prefix="beacon"
                description="Buttons, links and a faint tint. Every hue from 0 to 360 stays readable in light and dark. Black and white leaves color to the status."
            />
            <div className="grid @3xl:grid-cols-3 grid-cols-1 gap-6">
                <LookSelect
                    form={form}
                    name="beacon.backdrop"
                    label="Backdrop"
                    choices={beaconBackdrops}
                />
                <LookSelect
                    form={form}
                    name="beacon.corners"
                    label="Corners"
                    choices={uppiesCorners}
                />
                <LookSelect
                    form={form}
                    name="beacon.font"
                    label="Typeface"
                    choices={beaconLookSchema.shape.font.options}
                />
            </div>
            <LookSwitch
                form={form}
                name="beacon.showUptime"
                label="Uptime percentages"
                description="The number next to each service."
            />
            <LookSwitch
                form={form}
                name="beacon.showPastIncidents"
                label="Past incidents"
                description="The last five, with a link to the full history."
            />
            <LookTextFields form={form} prefix="beacon" />
        </LookSection>
    );
}

export function UppiesLookSection({ form }: { form: SettingsFormApi }) {
    return (
        <LookSection
            title="Uppies look"
            description={
                <>
                    The look options of the Uppies theme, ported from{" "}
                    <a
                        href="https://github.com/schmayterling/uppies"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline underline-offset-2"
                    >
                        uppies
                    </a>{" "}
                    by ryana may que.
                </>
            }
        >
            <AccentHueField
                form={form}
                prefix="uppies"
                description="Links, the brand name and focus rings. Any hue from 0 to 360 keeps its contrast in light and dark."
            />
            <div className="grid @3xl:grid-cols-3 grid-cols-1 gap-6">
                <LookSelect
                    form={form}
                    name="uppies.surface"
                    label="Background"
                    choices={uppiesSurfaces}
                />
                <LookSelect
                    form={form}
                    name="uppies.corners"
                    label="Corners"
                    choices={uppiesCorners}
                />
                <LookSelect
                    form={form}
                    name="uppies.font"
                    label="Typeface"
                    choices={uppiesFonts}
                />
            </div>
            <LookSwitch
                form={form}
                name="uppies.showStatusIcon"
                label="Status icon"
                description="The round icon next to the status sentence."
            />
            <LookTextFields form={form} prefix="uppies" />
        </LookSection>
    );
}
