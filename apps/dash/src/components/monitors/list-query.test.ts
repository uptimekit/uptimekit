import { createLoader } from "nuqs/server";
import { describe, expect, it } from "vitest";
import {
    getMonitorsListInput,
    MONITOR_LIST_LIMIT,
    monitorListSearchParams,
} from "./list-query";

const loadFilters = createLoader(monitorListSearchParams);

describe("getMonitorsListInput", () => {
    it("maps empty filters to an unfiltered first page", () => {
        expect(getMonitorsListInput(loadFilters(""))).toEqual({
            q: undefined,
            active: undefined,
            type: undefined,
            status: undefined,
            groupId: undefined,
            tagId: undefined,
            limit: MONITOR_LIST_LIMIT,
            offset: 0,
        });
    });

    it("passes URL filters through to the API input", () => {
        const filters = loadFilters(
            "?search=api&active=false&type=http&status=down&groupId=g1&tagId=t1",
        );

        expect(getMonitorsListInput(filters)).toMatchObject({
            q: "api",
            active: false,
            type: "http",
            status: "down",
            groupId: "g1",
            tagId: "t1",
        });
    });

    it("ignores filter values the API would reject", () => {
        const filters = loadFilters("?type=ftp&status=sideways");

        expect(getMonitorsListInput(filters)).toMatchObject({
            type: undefined,
            status: undefined,
        });
    });
});
