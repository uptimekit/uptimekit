import { describe, expect, it } from "vitest";
import { serializeGroups, toGroupItems } from "./structure-editor";

const monitor = {
    id: "monitor-1",
    name: "API",
    type: "http",
    style: "history",
    displayName: null,
    description: null,
};
const section = {
    id: "temp-1",
    name: "",
    collapsible: true,
    defaultCollapsed: false,
    monitors: [monitor],
};

function serialize(...groups: unknown[]) {
    return serializeGroups(toGroupItems({ groups }));
}

describe("serializeGroups", () => {
    it("treats a new section and its saved version as the same", () => {
        expect(serialize(section)).toBe(
            serialize({ ...section, id: "saved-id", name: "Untitled Section" }),
        );
    });

    it("sees edits to sections and monitors", () => {
        const original = serialize(section);

        expect(serialize({ ...section, name: "Core" })).not.toBe(original);
        expect(serialize(section, section)).not.toBe(original);
        expect(
            serialize({
                ...section,
                monitors: [{ ...monitor, displayName: "Public API" }],
            }),
        ).not.toBe(original);
    });
});
