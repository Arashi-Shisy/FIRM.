import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  // Wait for Windows editors to finish rewriting modules before Vite reads them.
  server: {
    watch: { awaitWriteFinish: { stabilityThreshold: 150, pollInterval: 30 } },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/node_modules/@supabase/")) return "supabase";
        },
      },
    },
  },
  plugins: [
    react(),
    {
      // Keep Fontsource's unicode ranges and swap behavior, with the UI's family names.
      name: "firm-fonts",
      enforce: "pre",
      transform(css, id) {
        if (
          !/\/node_modules\/@fontsource-variable\/(inter|noto-sans-jp)\/index\.css$/.test(
            id,
          )
        )
          return;
        return css
          .replace(/(Inter|Noto Sans JP) Variable/g, "$1")
          .replaceAll("font-weight: 100 900", "font-weight: 400 700");
      },
    },
  ],
});
