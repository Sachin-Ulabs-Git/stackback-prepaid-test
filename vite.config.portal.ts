import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

/**
 * PostCSS plugin — wraps every selector in the portal's compiled CSS with a
 * `#portal-root` ancestor so our utilities outscope the host Shopify theme.
 *
 * Without this, Tailwind emits class selectors like `.flex { display: flex; }`
 * at global specificity `0-1-0`. Themes that also define `.flex` (common)
 * either beat us or get beaten based on load order — unreliable across
 * merchants. Prefixing with `#portal-root` moves our rules to `0-1-1`, which
 * consistently wins against any plain-class theme declaration.
 *
 * Exempt selectors (left unscoped):
 *   - `:root` / `html` / `body` — where Tailwind parks CSS variables.
 *   - `*` + bare `::before` / `::after` / `::backdrop` — the universal reset.
 *   - Anything already referencing `#portal-root`.
 *   - Keyframe steps (`from`, `to`, `50%`) inside `@keyframes` blocks.
 */
function scopeToPortalRoot() {
  return {
    postcssPlugin: "scope-to-portal-root",
    // Use Once so we can inspect the source file and opt out of CSS Modules —
    // those get locally-hashed class names that can't collide with the theme,
    // and Vite's `composes:` resolver breaks if we prefix their selectors.
    Once(root: any) {
      const file: string = root.source?.input?.from || "";
      if (file.includes(".module.")) return;

      root.walkRules((rule: any) => {
        // Animation steps inside @keyframes (e.g. `from`, `50%`) aren't selectors.
        let p = rule.parent;
        while (p && p.type === "atrule") {
          if (p.name === "keyframes" || p.name === "-webkit-keyframes") return;
          p = p.parent;
        }

        rule.selectors = rule.selectors.map((sel: string) => {
          const t = sel.trim();
          if (!t) return sel;
          if (t === "*" || t === "::before" || t === "::after" || t === "::backdrop") return sel;
          if (t === ":root" || t === "html" || t === "body") return sel;
          if (t.startsWith("#portal-root")) return sel;
          return `#portal-root ${t}`;
        });
      });
    },
  };
}
(scopeToPortalRoot as any).postcss = true;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  publicDir: false,
  css: {
    postcss: {
      plugins: [scopeToPortalRoot()],
    },
  },
  build: {
    outDir: "public/portal",
    emptyDirFirst: true,
    watch: process.env.DOCKER_ENV === "true" ? {
      chokidar: {
        usePolling: true,
        interval: 1000,
      },
    } : undefined,
    rollupOptions: {
      input: {
        "portal-entry": path.resolve(__dirname, "app/portal/entry.tsx"),
        "portal-blocks": path.resolve(__dirname, "app/portal/block-entry.tsx"),
      },
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "portal-[name]-[hash].js",
        assetFileNames: "portal-assets[extname]",
        manualChunks: {
          "react-vendor": ["react", "react-dom"],
        },
      },
    },
  },
  resolve: {
    alias: {
      "~/portal": path.resolve(__dirname, "app/portal"),
    },
  },
});
