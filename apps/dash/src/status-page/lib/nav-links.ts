export interface NavLink {
    label: string;
    url: string;
}

const MAX_NAV_LINKS = 6;

// The links are written by the page's owner but shown to every visitor, so
// only http(s) addresses get through: no javascript: or data: links.
export function parseNavLinks(raw: string): NavLink[] {
    const links: NavLink[] = [];
    for (const line of raw.split("\n")) {
        const at = line.indexOf("|");
        if (at < 0) continue;
        const label = line.slice(0, at).trim();
        const url = line.slice(at + 1).trim();
        if (label && isWebAddress(url)) links.push({ label, url });
        if (links.length === MAX_NAV_LINKS) break;
    }
    return links;
}

function isWebAddress(value: string): boolean {
    try {
        const { protocol } = new URL(value);
        return protocol === "https:" || protocol === "http:";
    } catch {
        return false;
    }
}
