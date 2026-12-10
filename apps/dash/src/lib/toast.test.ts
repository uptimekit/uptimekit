import { afterEach, describe, expect, it, vi } from "vitest";
import { toastManager } from "@/components/ui/toast";
import { toast } from "./toast";

describe("toast", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("adds typed toasts", () => {
        const add = vi.spyOn(toastManager, "add").mockReturnValue("id");

        toast.success({ title: "Saved", description: "All good" });
        toast.error({ title: "Failed" });

        expect(add).toHaveBeenNthCalledWith(1, {
            type: "success",
            title: "Saved",
            description: "All good",
        });
        expect(add).toHaveBeenNthCalledWith(2, {
            type: "error",
            title: "Failed",
        });
    });

    it("maps an action button onto the toast action", () => {
        const add = vi.spyOn(toastManager, "add").mockReturnValue("id");
        const onClick = vi.fn();

        toast.action({
            id: "query-error:boom",
            title: "Error: boom",
            button: { title: "Retry", onClick },
        });

        expect(add).toHaveBeenCalledWith({
            id: "query-error:boom",
            title: "Error: boom",
            type: "error",
            actionProps: { children: "Retry", onClick },
        });
    });
});
