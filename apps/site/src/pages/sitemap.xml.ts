import { origin, pages } from "../lib/site";

export const GET = () =>
    new Response(
        `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map(({ path, updated }) => `<url><loc>${origin}${path}</loc><lastmod>${updated}</lastmod></url>`).join("\n")}
</urlset>
`,
        { headers: { "Content-Type": "application/xml" } },
    );
