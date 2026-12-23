import { Suspense } from "react";
import { CreateMonitorForm } from "@/components/monitors/create-form";

export default function CreateMonitorPage() {
    return (
        <div className="flex flex-1 flex-col gap-6">
            <div className="flex flex-col gap-2">
                <h1 className="font-semibold text-2xl">Create monitor</h1>
                <p className="text-muted-foreground text-sm">
                    Configure a new monitor to track the uptime and performance
                    of your services.
                </p>
            </div>

            <Suspense
                fallback={
                    <div className="flex flex-1 items-center justify-center py-12 text-muted-foreground">
                        Loading monitor form...
                    </div>
                }
            >
                <CreateMonitorForm />
            </Suspense>
        </div>
    );
}
