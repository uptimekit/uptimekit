import type { IconDefinition } from "@fortawesome/free-solid-svg-icons";
import type { SVGProps } from "react";

export interface FontAwesomeIconProps
    extends Omit<SVGProps<SVGSVGElement>, "children"> {
    icon: IconDefinition;
    title?: string;
}

/**
 * Renders a Font Awesome icon definition as inline SVG with the same markup
 * as `@fortawesome/react-fontawesome`. That package pulls in fontawesome-svg-core
 * (~35 kB gzipped) and injects its stylesheet at runtime on every page; this
 * renders without a runtime, and `.svg-inline--fa` is defined in styles/base.css.
 */
export function FontAwesomeIcon({
    icon,
    title,
    className,
    ...props
}: FontAwesomeIconProps) {
    // Lookups like `icons[status]` can miss at runtime; react-fontawesome
    // rendered nothing then, rather than failing the surrounding tree.
    if (!icon?.icon) {
        return null;
    }

    const [width, height, , , pathData] = icon.icon;
    const isLabelled = Boolean(title || props["aria-label"]);
    const paths = Array.isArray(pathData) ? pathData : [pathData];

    return (
        // biome-ignore lint/a11y/noSvgWithoutTitle: decorative unless a title or aria-label is passed, matching react-fontawesome
        <svg
            data-prefix={icon.prefix}
            data-icon={icon.iconName}
            className={
                className
                    ? `svg-inline--fa fa-${icon.iconName} ${className}`
                    : `svg-inline--fa fa-${icon.iconName}`
            }
            role="img"
            viewBox={`0 0 ${width} ${height}`}
            aria-hidden={isLabelled ? "false" : "true"}
            xmlns="http://www.w3.org/2000/svg"
            {...props}
        >
            {title ? <title>{title}</title> : null}
            {paths.map((d) => (
                <path key={d} fill="currentColor" d={d} />
            ))}
        </svg>
    );
}
