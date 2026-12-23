import { ConfigurationSettingsForm } from "@/components/admin/configuration-settings-form";

export default function AdminSettingsPage() {
    return (
        <div className="space-y-5">
            <div>
                <h1 className="font-semibold text-2xl">System Settings</h1>
                <p className="text-muted-foreground text-sm">
                    Global configuration for the UptimeKit instance.
                </p>
            </div>
            <ConfigurationSettingsForm />
        </div>
    );
}
