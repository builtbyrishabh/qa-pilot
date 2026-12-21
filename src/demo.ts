import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import { pathToFileURL } from "node:url";

export async function demo(
  port = 0,
  html = readFileSync(new URL("../examples/library.html", import.meta.url)),
) {
  const server = createServer((req, res) => {
    if (req.url?.split("?")[0] !== "/") {
      res.writeHead(404).end();
      return;
    }
    res
      .writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" })
      .end(html);
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("Missing port");
  return { url: "http://127.0.0.1:" + address.port + "/", close: () => server.close() };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log((await demo(4199)).url);
