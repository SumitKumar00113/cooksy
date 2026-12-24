import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const demoDirectory = fileURLToPath(new URL(".", import.meta.url));
const files = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/paneer-butter-masala.html", ["paneer-butter-masala.html", "text/html; charset=utf-8"]],
  ["/gulab-jamun.html", ["gulab-jamun.html", "text/html; charset=utf-8"]],
  ["/recipes.css", ["recipes.css", "text/css; charset=utf-8"]],
  ["/cooksy-widget.js", ["cooksy-widget.js", "text/javascript; charset=utf-8"]],
]);
const port = Number(process.env.PORT || 4174);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new RangeError("PORT must be an integer between 1 and 65535.");
}

createServer(async (request, response) => {
  const pathname = new URL(request.url || "/", "http://localhost").pathname;
  const file = files.get(pathname);
  if (!file) {
    response.writeHead(404).end("Not found");
    return;
  }

  try {
    const body = await readFile(resolve(demoDirectory, file[0]));
    response.writeHead(200, {
      "content-type": file[1],
      "x-content-type-options": "nosniff",
    });
    response.end(body);
  } catch (error) {
    console.error("[Cooksy demo] Could not read a static demo file.", error);
    response.writeHead(500).end("Could not load the demo.");
  }
}).listen(port, "127.0.0.1", () => {
  console.log(`Cooksy recipe demo: http://127.0.0.1:${port}`);
});
