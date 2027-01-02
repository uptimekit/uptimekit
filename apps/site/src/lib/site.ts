import { comparisons } from "./comparisons";

export const origin = "https://uptimekit.dev";
export const docs = "https://docs.uptimekit.dev";
export const github = "https://github.com/uptimekit/uptimekit";

export const summary =
    "UptimeKit is an open-source uptime monitor and status page you host yourself. Workers on your own servers check your services from many places, and you get alerted when most of them agree.";

export interface Page {
    path: string;
    title: string;
    description: string;
    /** When the content last changed. */
    updated: string;
}

export const home: Page = {
    path: "/",
    title: "UptimeKit: self-hosted uptime monitoring and status pages",
    description:
        "Open-source uptime monitoring you host yourself. Check from many places, get alerted when most agree, and publish status pages. Free, MIT licensed.",
    updated: "2027-01-02",
};

export const compare: Page = {
    path: "/vs/",
    title: "Open-source uptime monitoring tools compared",
    description:
        "UptimeKit, Uptime Kuma, Gatus and OneUptime side by side: where checks run, how each decides to alert, what you have to run, and which to choose.",
    updated: "2027-01-02",
};

export const guide: Page = {
    path: "/guides/multi-region-uptime-monitoring/",
    title: "How to monitor uptime from multiple locations",
    description:
        "How many locations you need, when to alert, and how to avoid false alarms from bad routes, dead workers and wrong clocks.",
    updated: "2027-01-02",
};

export const pages: Page[] = [
    home,
    compare,
    ...comparisons.map(({ slug, title, description, updated }) => ({
        path: `/vs/${slug}/`,
        title,
        description,
        updated,
    })),
    guide,
];

const organization = { "@id": `${origin}/#organization` };

/** The same three things on every page, so each page's own data can point to them. */
const siteGraph = [
    {
        "@type": "Organization",
        ...organization,
        name: "UptimeKit",
        url: `${origin}/`,
        logo: `${origin}/icon.png`,
        sameAs: [github],
    },
    {
        "@type": "WebSite",
        "@id": `${origin}/#website`,
        name: "UptimeKit",
        url: `${origin}/`,
        inLanguage: "en",
        publisher: organization,
    },
    {
        "@type": "SoftwareApplication",
        "@id": `${origin}/#software`,
        name: "UptimeKit",
        description: summary,
        url: `${origin}/`,
        applicationCategory: "DeveloperApplication",
        operatingSystem: "Linux, Docker",
        license: "https://opensource.org/license/mit",
        isAccessibleForFree: true,
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        softwareHelp: docs,
        screenshot: `${origin}/og.png`,
        sameAs: [github],
        publisher: organization,
    },
];

export function articleSchema(page: Page) {
    return {
        "@type": "TechArticle",
        headline: page.title,
        description: page.description,
        url: origin + page.path,
        mainEntityOfPage: origin + page.path,
        dateModified: page.updated,
        image: `${origin}/og.png`,
        inLanguage: "en",
        about: { "@id": `${origin}/#software` },
        author: organization,
        publisher: organization,
    };
}

export function breadcrumbSchema(...trail: [name: string, path: string][]) {
    return {
        "@type": "BreadcrumbList",
        itemListElement: [["UptimeKit", "/"], ...trail].map(
            ([name, path], index) => ({
                "@type": "ListItem",
                position: index + 1,
                name,
                item: origin + path,
            }),
        ),
    };
}

export function faqSchema(faqs: { question: string; answer: string }[]) {
    return {
        "@type": "FAQPage",
        mainEntity: faqs.map(({ question, answer }) => ({
            "@type": "Question",
            name: question,
            acceptedAnswer: { "@type": "Answer", text: answer },
        })),
    };
}

export function jsonLd(nodes: object[]) {
    return JSON.stringify({
        "@context": "https://schema.org",
        "@graph": [...siteGraph, ...nodes],
    }).replaceAll("<", "\\u003c");
}

export const formatDate = (date: string) =>
    new Date(date).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
    });
