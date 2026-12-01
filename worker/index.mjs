const roots = [
  { id: "3f6bb328bd3e809aad08c7ca6ff4e5c0", title: "圖書資訊學" },
  { id: "3f7bb328bd3e80ec9d26ebcd067cdeef", title: "技術服務" }
];
const notionVersion = "2026-12-01";
const privateHeaders = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" };

function json(data, status = 200) {
  return Response.json(data, { status, headers: privateHeaders });
}

async function notionMarkdown(id, token) {
  if (!/^[a-f0-9]{32}$/.test(id)) throw new Error("invalid-page-id");
  const uuid = id.replace(/^(........)(....)(....)(....)(............)$/, "$1-$2-$3-$4-$5");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch("https://api.notion.com/v1/pages/" + uuid + "/markdown?markdown_version=v2", {
      headers: { authorization: "Bearer " + token.trim(), "notion-version": notionVersion },
      redirect: "manual",
      signal: controller.signal
    });
    if (!response.ok) throw new Error("notion-" + response.status);
    const body = await response.json();
    if (typeof body.markdown !== "string") throw new Error("invalid-notion-response");
    return body;
  } finally {
    clearTimeout(timer);
  }
}

async function checkAccess(token, bucket) {
  if (!token) return json({ ok: false, error: "secret-missing" }, 503);
  const sources = await Promise.all(roots.map(async root => {
    try {
      const body = await notionMarkdown(root.id, token);
      return { title: root.title, readable: true, complete: !body.truncated };
    } catch (error) {
      const code = /^notion-\d{3}$|^invalid-notion-response$/.test(error.message) ? error.message
        : error.name === "AbortError" ? "notion-timeout"
        : /network|fetch|connect|outbound|redirect/i.test(error.message) ? "notion-network"
        : "notion-unavailable";
      return { title: root.title, readable: false, error: code };
    }
  }));
  const ok = sources.every(source => source.readable);
  return json({ ok, sources, storage: Boolean(bucket) }, ok ? 200 : 502);
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/notion/check" || pathname === "/api/notion/apply") {
      try {
        return await handleSync(request, env, pathname);
      } catch (error) {
        const code = /^(?:notion-\d{3}|notion-incomplete|notes-heading-missing|notes-index-empty|too-many-pages|invalid-notion-response)$/.test(error.message)
          ? error.message : "sync-failed";
        return json({ error: code }, code === "notion-429" ? 429 : 502);
      }
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
    }
    if (pathname === "/api/notion/status") {
      if (request.method !== "GET") return new Response(null, { status: 405 });
      return checkAccess(env.NOTION_TOKEN, env.BUCKET);
    }
    if (pathname === "/data.json" && env.BUCKET && request.method === "GET") {
      try {
        const state = await storedJson(env.BUCKET, stateKey);
        return json({ ...usableState(state?.value).map, syncInfo: { syncedAt: state?.value.syncedAt ?? null } });
      } catch {
        return json({ ...fixLawPlacement(publishedMap), syncInfo: { storageUnavailable: true } });
      }
    }
    const asset = Object.hasOwn(assets, pathname) ? assets[pathname] : null;
    if (!asset) return new Response("Not found", { status: 404, headers: privateHeaders });
    return new Response(request.method === "HEAD" ? null : asset.body, {
      headers: { ...privateHeaders, "content-type": asset.type }
    });
  }
};
