import { copyFileSync } from "node:fs";
copyFileSync("dist/index.html", "index.html");
for (const name of ["pdf.min.mjs", "pdf.worker.min.mjs"])
  copyFileSync("node_modules/pdfjs-dist/build/" + name, "dist/" + name);
copyFileSync("node_modules/pdfjs-dist/LICENSE", "dist/pdfjs-LICENSE");
