# site

The website at [uptimekit.dev](https://uptimekit.dev): the landing page, comparisons and guides, built with Astro into static files.

```bash
pnpm dev     # http://localhost:4321
pnpm build   # writes dist/, which any static host can serve
```

- Every page is listed in `src/lib/site.ts`. The sitemap, `llms.txt` and page metadata come from there. Change `updated` only when the content changes.
- Comparisons live in `src/lib/comparisons.ts`. Check facts against the other project's own docs and list them under `sources`.
- The screenshots come from the demo (`docker-compose.demo.yml`) in dark mode.
