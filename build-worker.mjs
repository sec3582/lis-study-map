import { mkdir, readFile, writeFile } from "node:fs/promises";

const assetTypes = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/notion-sync.js": ["notion-sync.js", "text/javascript; charset=utf-8"],
  "/reader-resize.js": ["reader-resize.js", "text/javascript; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
  "/data.json": ["data.json", "application/json; charset=utf-8"]
};

const assets = Object.fromEntries(await Promise.all(Object.entries(assetTypes).map(
  async ([route, [file, type]]) => [route, { body: await readFile(new URL("dist/" + file, import.meta.url), "utf8"), type }]
)));
assets["/index.html"] = assets["/"];
const runtime = await readFile(new URL("worker/index.mjs", import.meta.url), "utf8");
const sync = await readFile(new URL("worker/sync.mjs", import.meta.url), "utf8");
const notionLinks = await readFile(new URL("worker/notion-links.mjs", import.meta.url), "utf8");
const manifest = await readFile(new URL(".openai/hosting.json", import.meta.url), "utf8");
const bundle = "const assets = " + JSON.stringify(assets) + ";\n" + notionLinks + "\n" + sync + "\n" + runtime;
const worker = await import("data:text/javascript;base64," + Buffer.from(bundle).toString("base64"));
if (typeof worker.default?.fetch !== "function") throw new Error("Worker must export default.fetch");
for (const dir of ["dist/server/", "dist/.openai/"]) {
  await mkdir(new URL(dir, import.meta.url), { recursive: true });
}
await writeFile(new URL("dist/server/index.js", import.meta.url), bundle);
await writeFile(new URL("dist/.openai/hosting.json", import.meta.url), manifest);
