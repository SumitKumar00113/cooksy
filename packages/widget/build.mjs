import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, gzipSync } from "node:zlib";

const widgetDirectory = dirname(fileURLToPath(import.meta.url));
const outputDirectory = resolve(widgetDirectory, "dist");
const intermediateDirectory = resolve(outputDirectory, ".build");
const demoDirectory = resolve(widgetDirectory, "demo");
const moduleFiles = [
  resolve(intermediateDirectory, "packages", "shared", "src", "recipe-url.js"),
  resolve(intermediateDirectory, "packages", "shared", "src", "ingredient-parser.js"),
  resolve(intermediateDirectory, "packages", "shared", "src", "ingredient-scaler.js"),
  resolve(intermediateDirectory, "packages", "widget", "src", "recipe-jsonld.js"),
  resolve(intermediateDirectory, "packages", "widget", "src", "analytics.js"),
  resolve(intermediateDirectory, "packages", "widget", "src", "index.js"),
];

const parts = [];
for (const file of moduleFiles) {
  let javascript = await readFile(file, "utf8");
  javascript = javascript.replace(/^import\s[\s\S]*?;\r?\n/gm, "");
  javascript = javascript.replace(/^export\s+/gm, "");
  javascript = javascript.replace(/^export\s*\{\s*\};?\r?\n/gm, "");
  parts.push(javascript);
}

const bundle = `(() => {\n${parts.join("\n")}\n})();\n`;
const bundlePath = resolve(outputDirectory, "cooksy-widget.js");
const demoBundlePath = resolve(demoDirectory, "cooksy-widget.js");
await mkdir(outputDirectory, { recursive: true });
await mkdir(demoDirectory, { recursive: true });
await writeFile(bundlePath, bundle);
await writeFile(demoBundlePath, bundle);
await rm(intermediateDirectory, { recursive: true, force: true });

const bytes = Buffer.from(bundle);
const gzipBytes = gzipSync(bytes).byteLength;
const brotliBytes = brotliCompressSync(bytes).byteLength;
if (brotliBytes > 30 * 1024) {
  throw new Error(`Compressed widget exceeds 30 KB: ${brotliBytes} bytes`);
}

console.log(`Built ${bundlePath}`);
console.log(`Copied ${demoBundlePath}`);
console.log(`Bundle: ${bytes.byteLength} bytes; gzip: ${gzipBytes}; Brotli: ${brotliBytes}`);
