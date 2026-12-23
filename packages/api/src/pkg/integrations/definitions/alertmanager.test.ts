import { describe, expect, it, vi } from "vitest";

vi.mock("@uptimekit/db", () => ({ db: {} }));

import { findIncidentToResolve, isKnownFiring } from "./alertmanager";

const FIRST = "2026-01-01T10:00:00Z";
const FIRST_END = "2026-01-01T11:00:00Z";
const SECOND = "2026-01-01T12:00:00Z";
const SECOND_END = "2026-01-01T13:00:00Z";

function alert(startsAt: string, endsAt = "0001-01-01T00:00:00Z") {
    return {
        status: "firing" as const,
        labels: {},
        annotations: {},
        startsAt,
        endsAt,
        fingerprint: "f1",
    };
}

function incident(startsAt: string | null, endedAt: string | null = null) {
    return {
        externalId: startsAt ? `f1:${startsAt}` : "f1",
        startedAt: new Date(startsAt ?? FIRST),
        endedAt: endedAt ? new Date(endedAt) : null,
    };
}

describe("isKnownFiring", () => {
    it.each([
        ["nothing yet", [], FIRST, false],
        ["open", [incident(FIRST)], FIRST, true],
        [
            "resolved here, still firing",
            [incident(FIRST, FIRST_END)],
            FIRST,
            true,
        ],
        ["fires again", [incident(FIRST, FIRST_END)], SECOND, false],
        [
            "resolved before the upgrade",
            [incident(null, FIRST_END)],
            FIRST,
            true,
        ],
        ["again after the upgrade", [incident(null, FIRST_END)], SECOND, false],
    ])("%s", (_name, incidents, startsAt, expected) => {
        expect(isKnownFiring(incidents, alert(startsAt))).toBe(expected);
    });
});

describe("findIncidentToResolve", () => {
    it("ignores a late resolution of an earlier firing", () => {
        const current = incident(SECOND);

        expect(
            findIncidentToResolve([current], alert(FIRST, FIRST_END)),
        ).toBeUndefined();
        expect(
            findIncidentToResolve([current], alert(SECOND, SECOND_END)),
        ).toBe(current);
    });

    it("closes incidents opened before the upgrade", () => {
        const legacy = incident(null);
        expect(findIncidentToResolve([legacy], alert(FIRST, FIRST_END))).toBe(
            legacy,
        );
    });
});
