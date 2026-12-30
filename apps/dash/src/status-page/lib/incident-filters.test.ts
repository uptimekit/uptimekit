import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { buildCutoffFilter, buildEndedFilter } from "./incident-filters";

const now = new Date("2026-12-30T04:00:00Z");

function toQuery(filter: ReturnType<typeof buildEndedFilter>) {
    if (!filter) throw new Error("filter is empty");
    return new PgDialect().sqlToQuery(filter);
}

describe("incident filters", () => {
    it("ends maintenance once its planned end has passed", () => {
        const { sql, params } = toQuery(buildEndedFilter(true, now));

        expect(sql).toBe(
            '("incident"."ended_at" is not null or "incident"."planned_end_at" <= $1)',
        );
        expect(params).toEqual([now.toISOString()]);
    });

    it("drops maintenance from a period by its planned end", () => {
        expect(toQuery(buildCutoffFilter(true, now)).sql).toContain(
            '("incident"."ended_at" is null and ("incident"."planned_end_at" is null or "incident"."planned_end_at" >= $3))',
        );
    });

    it("ignores the planned end of other incidents", () => {
        for (const filter of [
            buildEndedFilter(false, now),
            buildCutoffFilter(false, now),
        ]) {
            expect(toQuery(filter).sql).not.toContain("planned_end_at");
        }
    });
});
