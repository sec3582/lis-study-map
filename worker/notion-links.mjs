function linkedNotionId(url) {
  try {
    const target = new URL(decodeText(url).trim(), "https://app.notion.com/");
    if (!["https:", "http:"].includes(target.protocol) || target.username || target.password) return null;
    const finalSegment = target.pathname.replace(/\/$/, "").split("/").at(-1);
    if (!/(?:^|-)(?:[0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.test(finalSegment)) {
      return null;
    }
    if (target.hostname === "notion.site" || target.hostname.endsWith(".notion.site")) {
      return candidateId("https://app.notion.com" + target.pathname);
    }
    return candidateId(target.href);
  } catch {
    return null;
  }
}

function escapedLinkMarker(line, index) {
  let slashes = 0;
  while (line[index - slashes - 1] === "\\") slashes++;
  return slashes % 2 === 1;
}

function explicitNoteLinks(line) {
  const source = line.replace(/(?<![\\\x60])(\x60+)(?!\x60).*?(?<!\x60)\1(?!\x60)/g, span => " ".repeat(span.length));
  const targets = [];
  const add = (index, url) => {
    const id = linkedNotionId(url);
    if (id) targets.push({ index, id });
  };

  const mentions = /<mention(?=\s|>)((?:[^>"']|"[^"]*"|'[^']*')*)>.*?<\/mention\s*>/gi;
  const attributes = /([^\s=/"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  for (const match of source.matchAll(mentions)) {
    if (escapedLinkMarker(source, match.index)) continue;
    const url = [...match[1].matchAll(attributes)].find(attribute => attribute[1].toLowerCase() === "url");
    if (url) add(match.index, url[2] ?? url[3]);
  }

  const links = /(!?)\[(?:\\.|[^\[\]\\]|\[(?:\\.|[^\[\]\\])*\])*\]\(\s*(?:<([^<>\s]+)>|([^\s()<>]+))(?:\s+(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:\\.|[^)\\])*\)))?\s*\)/g;
  for (const match of source.matchAll(links)) {
    const escaped = escapedLinkMarker(source, match.index);
    if (match[1] ? !escaped : escaped) continue;
    add(match.index, match[2] ?? match[3]);
  }

  targets.sort((left, right) => left.index - right.index);
  return [...new Set(targets.map(target => target.id))];
}

function notionLinkKey({ fromPageId, toPageId }) {
  return fromPageId + "/" + toPageId;
}

function notionLinksFor(scan, activeIds) {
  const links = new Map();
  for (const { id: fromPageId, references } of Object.values(scan.pages)) {
    if (!activeIds.has(fromPageId) || !Array.isArray(references)) continue;
    for (const toPageId of references) {
      if (fromPageId === toPageId || !activeIds.has(toPageId)) continue;
      const link = { fromPageId, toPageId };
      links.set(notionLinkKey(link), link);
    }
  }
  return [...links.values()];
}

function diffNotionLinks(previous, next, titles) {
  const index = links => new Map((links ?? []).map(link => [notionLinkKey(link), link]));
  const earlier = index(previous);
  const later = index(next);
  const changed = (first, second) => [...first].filter(([key]) => !second.has(key))
    .map(([, { fromPageId, toPageId }]) => ({
      fromPageId,
      toPageId,
      fromTitle: titles.get(fromPageId) ?? fromPageId,
      toTitle: titles.get(toPageId) ?? toPageId
    }));
  return { added: changed(later, earlier), removed: changed(earlier, later) };
}
