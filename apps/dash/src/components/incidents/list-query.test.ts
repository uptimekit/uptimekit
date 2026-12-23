import { describe, expect, it } from "vitest";
import { getIncidentsListInput } from "./list-query";

const filters = {
    search: "",
    status: "open" as const,
    severity: null,
    type: null,
    monitorId: null,
    statusPageId: null,
    page: 1,
    pageSize: "25" as const,
};

describe("getIncidentsListInput", () => {
    it("asks for one severity, or for everything except maintenance", () => {
        expect(
            getIncidentsListInput({ ...filters, severity: "major" }),
        ).toMatchObject({ severity: "major" });

        const input = getIncidentsListInput({
            ...filters,
            severity: "not-maintenance",
        });
        expect(input).toMatchObject({ excludeMaintenance: true });
        expect(input).not.toHaveProperty("severity");
    });
});
