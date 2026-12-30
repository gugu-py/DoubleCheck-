import { readFileSync } from 'node:fs';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default {
  root: 'web',
  plugins: [svelte(), viteSingleFile({ deleteInlinedFiles: false }), {
    name: 'reader-bundle', enforce: 'post',
    // Vite needs the chunks for license discovery before we discard them.
    generateBundle: { order: 'post', handler(_, bundle) {
      if (bundle['workspace.html'].source.includes('<script type="module" crossorigin src=')) this.error('Reader script was not inlined');
      for (const file of Object.keys(bundle)) {
        if (/\.(js|css)$/.test(file)) delete bundle[file];
      }
      for (const file of ['web/annotorious-LICENSE', 'node_modules/@panzoom/panzoom/MIT-License.txt', 'node_modules/ag-grid-community/LICENSE.txt', 'internal/evidence/NOTICE.md']) {
        bundle['licenses.md'].source += `\n## ${file}\n\n${readFileSync(file, 'utf8')}\n`;
      }
    } },
  }],
  build: {
    outDir: '../dist', emptyOutDir: true,
    license: { fileName: 'licenses.md' },
    rollupOptions: { input: 'web/workspace.html' },
  },
};
