// The wall tablet's page, separate from the app: npx vite build -c tablet/vite.config.ts
// The tablet is stuck on Chrome 106, so the output must run there.
import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: here("."),
  publicDir: false,
  build: { outDir: here("../dist-tablet"), emptyOutDir: true, target: "chrome100", rollupOptions: { input: here("./index.html") } },
});
