import { svelte } from "@sveltejs/vite-plugin-svelte";
import { viteSingleFile } from "vite-plugin-singlefile";
export default ({ mode }) => ({
  root: "web",
  // Keep chunks through Vite's license pass. bundle.js removes the inlined copies.
  plugins: [svelte(), viteSingleFile({ deleteInlinedFiles: false })],
  build: {
    outDir: "../dist",
    emptyOutDir: mode !== 'workspace',
    license: { fileName: `${mode}-licenses.md` },
    rollupOptions: mode === 'workspace' ? { input: 'web/workspace.html' } : {},
  },
});
