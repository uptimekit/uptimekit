import type { IconDefinition } from "@fortawesome/free-solid-svg-icons";
import { faCheck } from "@fortawesome/free-solid-svg-icons";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FontAwesomeIcon } from "./font-awesome-icon";

describe("FontAwesomeIcon", () => {
    it("renders react-fontawesome compatible markup", () => {
        const markup = renderToStaticMarkup(
            <FontAwesomeIcon icon={faCheck} className="size-4" />,
        );

        expect(markup).toContain('class="svg-inline--fa fa-check size-4"');
        expect(markup).toContain('data-icon="check"');
        expect(markup).toContain('aria-hidden="true"');
        expect(markup).toContain(
            `viewBox="0 0 ${faCheck.icon[0]} ${faCheck.icon[1]}"`,
        );
        expect(markup).toContain('fill="currentColor"');
    });

    it("is exposed to assistive tech when labelled", () => {
        const withTitle = renderToStaticMarkup(
            <FontAwesomeIcon icon={faCheck} title="Done" />,
        );
        const withLabel = renderToStaticMarkup(
            <FontAwesomeIcon icon={faCheck} aria-label="Done" />,
        );

        expect(withTitle).toContain('aria-hidden="false"');
        expect(withTitle).toContain("<title>Done</title>");
        expect(withLabel).toContain('aria-hidden="false"');
    });

    it("renders nothing for a missing icon", () => {
        const missing = undefined as unknown as IconDefinition;

        expect(renderToStaticMarkup(<FontAwesomeIcon icon={missing} />)).toBe(
            "",
        );
    });
});
