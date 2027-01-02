import { defineConfig } from "astro/config";

export default defineConfig({
    site: "https://uptimekit.dev",
    // Any static host serves a folder's index.html at its address with the slash.
    trailingSlash: "always",
    build: { inlineStylesheets: "always" },
});
