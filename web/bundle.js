import { appendFileSync, copyFileSync, readFileSync, readdirSync, unlinkSync } from "node:fs";
for (const file of readdirSync('dist')) {
  if (/\.(js|css)$/.test(file)) unlinkSync(`dist/${file}`);
}
copyFileSync("dist/index.html", "index.html");
for (const name of ["pdf.min.mjs", "pdf.worker.min.mjs"])
  copyFileSync("node_modules/pdfjs-dist/build/" + name, "dist/" + name);
copyFileSync("node_modules/pdfjs-dist/LICENSE", "dist/pdfjs-LICENSE");
// Upstream notices missing from Vite's package metadata pass.
for (const file of ['web/annotorious-LICENSE', 'node_modules/@panzoom/panzoom/MIT-License.txt', 'node_modules/ag-grid-community/LICENSE.txt']) {
  appendFileSync('dist/workspace-licenses.md', `\n## ${file}\n\n${readFileSync(file, 'utf8')}\n`);
}
