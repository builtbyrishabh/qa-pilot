import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
const root = resolve(process.argv[2] ?? "docs");
const mime: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".json": "application/json",
  ".mp4": "video/mp4",
};
createServer(async (req, res) => {
  const pathname = (req.url ?? "/").split("?")[0];
  const path = resolve(root, "." + pathname + (pathname.endsWith("/") ? "index.html" : ""));
  const type = mime[extname(path)];
  if (!path.startsWith(root + sep) || !type) {
    res.writeHead(404).end();
    return;
  }
  try {
    const file = await readFile(path);
    res.writeHead(200, { "Content-Type": type }).end(file);
  } catch {
    res.writeHead(404).end();
  }
}).listen(4200, "127.0.0.1", () => console.log("http://127.0.0.1:4200/"));
