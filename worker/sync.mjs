const stateKey = "study-map.json";
const previewKey = "notion-preview.json";
const chunkSize = 5;
const publishedMap = JSON.parse(assets["/data.json"].body);
const previewLifetime = 30 * 60 * 1000;
const classifierVersion = 4;
const libraryLawId = "6abbb328bd3e8276b95a8117b232f332";
const regulationsGroupId = "library-regulations";
const lawNote = publishedMap.pages.find(page => page.id === libraryLawId);
const regulationsGroup = publishedMap.groups.find(group => group.id === regulationsGroupId);
const lawRelationUpdates = new Map(publishedMap.relations
  .filter(link => ["modern-definition-in-law", "library-formats-to-regulation"].includes(link.id))
  .map(link => [link.id, link]));

const groupRules = {
  "library-information-science": [
    [/^(?:[AＡ][.．、：\s]+)?圖書館學(?=$|[：:、\s])/i, "library-science"],
    [/^(?:[BＢ][.．、：\s]+)?共用概念(?=$|[：:、\s])/i, "concepts"],
    [/^(?:[CＣ][.．、：\s]+)?資訊科學(?=$|[：:、\s])/i, "information-science"],
    [/^(?:[DＤ][.．、：\s]+)?學科交會(?:與應用)?(?=$|[：:、\s])/i, "integration"],
    [/^(?:[EＥ][.．、：\s]+)?資料科學(?=$|[：:、\s])/i, "data-science"],
    [/^壹[、．.]\s*圖書館(?=$|[：:、\s])/, "library"],
    [/^(?:[壹貳參肆伍陸柒捌玖拾]+[、．.]\s*)?圖書館相關法規/, regulationsGroupId]
  ],
  "technical-service": [
    [/資訊組織概論/, "information-organization"],
    [/中國古代目錄學/, "chinese-cataloging"],
    [/西方目錄學/, "western-bibliography"],
    [/編目概論/, "cataloging"]
  ]
};
const sourceSubjects = publishedMap.subjects.map(subject => ({ ...subject, pageId: subject.url.split("/").at(-1) }));
const examLabel = /^(?:[壹貳參肆伍陸柒捌玖拾一二三四五六七八九十\d]+[、.．]\s*)?(?:(?:歷屆|國考|練習|模擬|選擇|申論)?(?:考題|試題|題目|題庫|測驗題)|考古題|作答|答題|參考答案)/;
const examYear = /(?:^|[（(【\s])\d{2,3}\s*年?\s*(?:初考|高考|普考|地方特考|特考).{0,32}(?:題|問|作答|答)/;
const pageTag = /<page\b[^>]*\burl=["']([^"']+)["'][^>]*>([\s\S]*?)<\/page\s*>/g;

async function storedJson(bucket, key) {
  const object = await bucket.get(key);
  return object ? { value: await object.json(), etag: object.etag } : null;
}

async function storeIfUnchanged(bucket, key, value, etag) {
  const onlyIf = etag ? { etagMatches: etag } : { etagDoesNotMatch: "*" };
  return bucket.put(key, JSON.stringify(value), { onlyIf });
}

function fixLawPlacement(map) {
  return {
    ...map,
    groups: map.groups.some(group => group.id === regulationsGroupId) ? map.groups : [...map.groups, regulationsGroup],
    subjects: map.subjects.map(subject => subject.id === "library-information-science" &&
      !subject.groupIds.includes(regulationsGroupId)
      ? { ...subject, groupIds: [...subject.groupIds, regulationsGroupId] } : subject),
    pages: map.pages.map(page => page.id === libraryLawId
      ? { ...page, title: lawNote.title, shortTitle: lawNote.shortTitle, group: regulationsGroupId, sourceChapter: lawNote.sourceChapter }
      : page),
    relations: map.relations.map(link => lawRelationUpdates.has(link.id) ? { ...link, ...lawRelationUpdates.get(link.id) } : link)
  };
}

function usableState(saved) {
  const state = saved ?? { map: publishedMap, revisions: {}, syncedAt: null };
  return { ...state, map: fixLawPlacement(state.map) };
}

function decodeText(value) {
  return value.replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (_, entity) =>
    ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" })[entity]);
}

function plainText(value) {
  return decodeText(value
    .replace(/!\[([^\]]*)\]\([^\n]*?\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^\n]*?\)/g, "$1")
    .replace(/<\/t[dh]>/gi, "｜")
    .replace(/<\/tr>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/\*\*|__|~~|`/g, "")
    .replace(/<unknown[^>]*>/g, "")
    .trim());
}

function candidateId(url) {
  try {
    const target = new URL(url, "https://app.notion.com/");
    if (!["notion.so", "www.notion.so", "app.notion.com", "notion.com", "www.notion.com"].includes(target.hostname)) return null;
    return target.pathname.match(/([0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/?$/i)?.[1]
      .replaceAll("-", "").toLowerCase() ?? null;
  } catch {
    return null;
  }
}

function cleanTitle(value) {
  return plainText(value).replace(/\s+/g, " ").trim().slice(0, 1000);
}

function exam(text) {
  return examLabel.test(text.trim()) || examYear.test(text);
}

function parseNotes(markdown, item, groupById) {
  const childTags = [];
  const children = [];
  const sections = [];
  const references = new Set();
  const normalized = markdown.replace(pageTag, (_, url, title) => {
    const id = candidateId(url);
    if (!id) return "";
    childTags.push({ id, title: cleanTitle(title) });
    return "\n<child-index:" + (childTags.length - 1) + ">\n";
  });
  let insideNotes = !item.root;
  let sawNotes = false;
  let examLevel = null;
  let group = item.group;
  let groupLevel = null;
  let sourceHeading = item.sourceHeading;
  const availableGroups = item.root ? sourceSubjects.find(subject => subject.id === item.subjectId).groupIds : [];
  let title = "筆記內容";
  let lines = [];
  let fenced = false;
  let startsWithRootTitle = true;
  function finishSection() {
    const text = lines.join("\n").trim();
    if (text) sections.push({ title, text });
    lines = [];
  }

  for (const raw of normalized.split(/\r?\n/)) {
    if (/^\s*```/.test(raw)) {
      fenced = !fenced;
      continue;
    }
    const heading = !fenced && /^\s{0,3}(#{1,6})\s+(.+?)\s*$/.exec(raw);
    if (heading) {
      const level = heading[1].length;
      const text = cleanTitle(heading[2]);
      if (item.root && level <= 2 && /^筆記(?:$|\s)/.test(text)) {
        insideNotes = true;
        sawNotes = true;
        examLevel = null;
        group = null;
        groupLevel = null;
        sourceHeading = undefined;
        continue;
      }
      if (examLevel !== null && level <= examLevel) examLevel = null;
      if (exam(text)) examLevel = level;
      if (item.root) {
        if (level <= 2) insideNotes = false;
        const knownGroup = insideNotes && examLevel === null
          ? groupRules[item.subjectId].find(([pattern]) => pattern.test(text))?.[1]
          : null;
        if (knownGroup) {
          group = knownGroup;
          groupLevel = level;
          sourceHeading = text;
        } else if (groupLevel !== null && level <= groupLevel) {
          group = null;
          groupLevel = null;
          sourceHeading = text;
        } else if (insideNotes && !group && level >= 3) {
          sourceHeading = text;
        }
      }
      if (!item.root && level === 1 && startsWithRootTitle && text === item.title) {
        startsWithRootTitle = false;
        continue;
      }
      startsWithRootTitle = false;
      if (insideNotes && examLevel === null) {
        finishSection();
        title = text || "筆記內容";
        if (!item.root) for (const target of explicitNoteLinks(heading[2])) references.add(target);
      }
      continue;
    }
    if (!insideNotes || examLevel !== null) continue;
    const childMatch = /^<child-index:(\d+)>$/.exec(raw.trim());
    if (childMatch) {
      const child = childTags[Number(childMatch[1])];
      const existingGroup = availableGroups.includes(groupById[child.id]) ? groupById[child.id] : null;
      const lawGroup = child.id === libraryLawId && availableGroups.includes(regulationsGroupId) ? regulationsGroupId : null;
      if (child.title && !exam(child.title)) children.push({
        ...child, subjectId: item.subjectId, parentId: item.root ? null : item.id,
        group: (item.root ? lawGroup ?? group ?? existingGroup : item.group) ?? null,
        sourceHeading
      });
      continue;
    }
    if (item.root || /^\s*<\/?(?:callout|details|toggle|table|columns?|colgroup|col|summary)(?:\s|>|\/)/i.test(raw) &&
      !plainText(raw)) continue;
    const text = plainText(raw);
    if (!exam(text)) {
      lines.push(text);
      if (!fenced) for (const target of explicitNoteLinks(raw)) references.add(target);
    }
  }
  finishSection();
  if (item.root && !sawNotes) throw new Error("notes-heading-missing");
  if (item.root && !children.length) throw new Error("notes-index-empty");
  return { children, sections, references: [...references] };
}

async function digest(value) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(hash), number => number.toString(16).padStart(2, "0")).join("");
}

async function compactSections(sections, previous = []) {
  const excerpts = sections.slice(0, 100);
  const counts = new Map();
  for (const section of excerpts) counts.set(section.title, (counts.get(section.title) ?? 0) + 1);
  const used = new Set();
  const reserved = new Set(previous.map(section => section.id));
  const result = [];
  for (const { title, text } of excerpts) {
    const quote = text.slice(0, 2400);
    const sameHeading = previous.filter(section => section.title === title && !used.has(section.id));
    const prior = sameHeading.find(section => section.quote === quote)
      ?? (counts.get(title) === 1 && sameHeading.length === 1 ? sameHeading[0] : null);
    let id = prior?.id;
    if (!id) {
      const key = counts.get(title) === 1 ? [title] : [title, quote];
      const base = "notion-source-" + (await digest(key)).slice(0, 16);
      id = base;
      for (let suffix = 2; reserved.has(id) || used.has(id); suffix++) id = base + "-" + suffix;
    }
    used.add(id);
    result.push({ id, title, guide: "", quote });
  }
  return result;
}

function noteIdentity(page) {
  return { title: page.title, parentId: page.parentId, group: page.group };
}

function excerptMatches(text, sections) {
  const normalized = value => value.normalize("NFKC").replace(/[^\p{L}\p{N}]/gu, "");
  const body = normalized(text);
  return sections.every(section =>
    section.quote.split(/\n+/).map(normalized).filter(line => line.length >= 19).every(line => body.includes(line)));
}

function makeChanges(scan, state) {
  const existing = new Map(state.map.pages.map(page => [page.id, page]));
  const changes = [];
  let unchanged = 0;
  let unclassified = 0;
  for (const item of Object.values(scan.pages)) {
    const current = existing.get(item.id);
    if (!item.group) {
      changes.push({ ...item, kind: "unclassified" });
      unclassified++;
      continue;
    }
    const before = state.revisions[item.id];
    const identityChanged = current && JSON.stringify(noteIdentity(current)) !== JSON.stringify(noteIdentity(item));
    if (!current || current.sync?.removed) changes.push({ ...item, kind: "added" });
    else if (identityChanged || (before && before !== item.revision)) {
      changes.push({ ...item, beforeGroup: current.group, beforeParentId: current.parentId, kind: "modified" });
    }
    else if (!before && item.review) changes.push({ ...item, kind: "review" });
    else unchanged++;
  }
  for (const page of existing.values()) {
    if (!page.sync?.removed && !scan.pages[page.id]) {
      changes.push({ id: page.id, title: page.title, kind: "removed", group: page.group });
    }
  }
  return { changes, unchanged, unclassified };
}

function planImport(scan, state) {
  const diff = makeChanges(scan, state);
  const active = new Set(state.map.pages.filter(page => !page.sync?.removed).map(page => page.id));
  const titles = new Map(state.map.pages.map(page => [page.id, page.title]));
  const affected = new Set();
  for (const change of diff.changes) {
    titles.set(change.id, change.title);
    if (change.kind === "unclassified") continue;
    affected.add(change.id);
    if (change.kind === "removed") active.delete(change.id);
    else active.add(change.id);
  }
  const notionLinks = notionLinksFor(scan, active);
  const linkChanges = diffNotionLinks(state.map.notionLinks, notionLinks, titles);
  if (state.map.notionLinks) {
    for (const link of [...linkChanges.added, ...linkChanges.removed]) affected.add(link.fromPageId);
  }
  const reviewRelations = state.map.relations.filter(link => affected.has(link.from.pageId) || affected.has(link.to.pageId));
  return { ...diff, notionLinks, linkChanges, reviewRelations, titles, affected };
}

function previewResponse(scan, state) {
  if (scan.queue.length) return {
    stage: "scanning", id: scan.id, checked: Object.keys(scan.pages).length, remaining: scan.queue.length
  };
  const { changes, unchanged, unclassified, linkChanges, reviewRelations, titles } = planImport(scan, state);
  const groupNames = new Map(state.map.groups.map(group => [group.id, group.title]));
  return {
    stage: "review", id: scan.id, first: !state.syncedAt, unchanged, unclassified,
    changes: changes.map(change => ({
      id: change.id, title: change.title, kind: change.kind, group: change.group,
      sourceHeading: change.sourceHeading,
      fromGroup: groupNames.get(change.beforeGroup), toGroup: groupNames.get(change.group),
      placementChanged: change.kind === "modified" &&
        (change.group !== change.beforeGroup || change.parentId !== change.beforeParentId),
      fromParent: titles.get(change.beforeParentId), toParent: titles.get(change.parentId)
    })),
    linkChanges,
    reviewRelations: reviewRelations.map(link => ({
      id: link.id, label: link.label, fromTitle: titles.get(link.from.pageId), toTitle: titles.get(link.to.pageId)
    }))
  };
}

async function advanceScan(scan, state, token) {
  const existing = new Map(state.map.pages.map(page => [page.id, page]));
  const groupById = Object.fromEntries(state.map.pages.map(page => [page.id, page.group]));
  for (let count = 0; count < chunkSize && scan.queue.length; count++) {
    if (count) await new Promise(resolve => setTimeout(resolve, 370));
    const item = scan.queue.shift();
    const body = await notionMarkdown(item.id, token);
    if (body.truncated || body.unknown_block_ids?.length || body.markdown.length > 400000) {
      throw new Error("notion-incomplete");
    }
    const parsed = parseNotes(body.markdown, item, groupById);
    for (const child of parsed.children) {
      if (!scan.seen.includes(child.id)) {
        scan.seen.push(child.id);
        scan.queue.push(child);
      }
    }
    if (scan.seen.length > 400) throw new Error("too-many-pages");
    if (item.root) continue;
    const before = existing.get(item.id);
    const revision = await digest([noteIdentity(item), parsed.sections]);
    const review = Boolean(!state.revisions[item.id] && before &&
      !excerptMatches(parsed.sections.map(section => section.text).join("\n"), before.sections));
    const previousSections = before?.sync?.imported ? before.sections : before?.sync?.sections;
    scan.pages[item.id] = { ...item, revision, review, references: parsed.references,
      sections: await compactSections(parsed.sections, previousSections) };
  }
}

function mergeSnapshot(scan, state) {
  const { changes, unclassified, notionLinks, linkChanges, reviewRelations, affected } = planImport(scan, state);
  const edits = new Map(state.map.pages.map(page => [page.id, page]));
  const syncedAt = new Date().toISOString();
  for (const change of changes) {
    if (change.kind === "unclassified") continue;
    const previous = edits.get(change.id);
    if (change.kind === "removed") {
      edits.set(change.id, { ...previous, sync: { ...previous.sync, removed: true, needsReview: true } });
      continue;
    }
    const origin = {
      id: change.id, ...noteIdentity(change), url: "https://app.notion.com/p/" + change.id
    };
    const fallback = [{ id: "notion-source-1", title: "筆記來源", guide: "", quote: "此頁的內容可從 Notion 原頁閱讀。" }];
    if (previous && !previous.sync?.imported) {
      edits.set(change.id, {
        ...previous, ...origin, shortTitle: previous.title === change.title ? previous.shortTitle : change.title,
        sync: { removed: false, needsReview: true, sections: change.sections }
      });
    } else {
      edits.set(change.id, {
        ...origin, shortTitle: change.title, guide: "", sections: change.sections.length ? change.sections : fallback,
        sync: { imported: true, needsReview: true, removed: false }
      });
    }
  }
  for (const id of affected) {
    const page = edits.get(id);
    if (page && !page.sync?.needsReview) edits.set(id, { ...page, sync: { ...page.sync, needsReview: true } });
  }
  const revisions = Object.fromEntries(Object.values(scan.pages).map(page => [page.id, page.revision]));
  const reviewIds = new Set(reviewRelations.map(link => link.id));
  const relations = state.map.relations.map(link => reviewIds.has(link.id)
    ? { ...link, needsReview: true } : link);
  return {
    map: { ...state.map, pages: [...edits.values()], relations, notionLinks }, revisions, syncedAt, lastImport: scan.id,
    imported: changes.length - unclassified, linksChanged: linkChanges.added.length + linkChanges.removed.length
  };
}

function importResponse(state) {
  return json({ stage: "imported", count: state.imported, linksChanged: state.linksChanged ?? 0, syncedAt: state.syncedAt });
}

async function handleSync(request, env, pathname) {
  if (request.method !== "POST") return json({ error: "method-not-allowed" }, 405);
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "invalid-origin" }, 403);
  if (!request.headers.get("content-type")?.startsWith("application/json")) return json({ error: "invalid-request" }, 415);
  if (!env.NOTION_TOKEN || !env.BUCKET) return json({ error: "sync-not-configured" }, 503);
  const body = await request.text();
  if (body.length > 1200) return json({ error: "invalid-request" }, 400);
  let input;
  try { input = JSON.parse(body); } catch { return json({ error: "invalid-request" }, 400); }
  if (!input || typeof input !== "object" || (input.id && !/^[0-9a-f-]{36}$/.test(input.id))) {
    return json({ error: "invalid-request" }, 400);
  }

  const current = await storedJson(env.BUCKET, stateKey);
  const state = usableState(current?.value);
  const base = current?.etag ?? null;
  const preview = await storedJson(env.BUCKET, previewKey);
  if (pathname === "/api/notion/apply") {
    if (input.id && input.id === state.lastImport) {
      return importResponse(state);
    }
    if (!preview || preview.value.classifierVersion !== classifierVersion ||
      !input.id || input.id !== preview.value.id || preview.value.queue.length ||
      preview.value.base !== base || Date.now() - preview.value.created > previewLifetime) {
      return json({ error: "preview-expired" }, 409);
    }
    const updated = mergeSnapshot(preview.value, state);
    if (!await storeIfUnchanged(env.BUCKET, stateKey, updated, base)) return json({ error: "preview-expired" }, 409);
    return importResponse(updated);
  }

  let scan;
  if (input.id) {
    scan = preview?.value;
    if (!scan || scan.classifierVersion !== classifierVersion ||
      input.id !== scan.id || scan.base !== base || Date.now() - scan.created > previewLifetime) {
      return json({ error: "preview-expired" }, 409);
    }
    if (!scan.queue.length) return json(previewResponse(scan, state));
  } else {
    const queue = sourceSubjects.map(subject => ({ id: subject.pageId, title: subject.title, subjectId: subject.id, root: true }));
    scan = { id: crypto.randomUUID(), classifierVersion, created: Date.now(), base, seen: queue.map(item => item.id), queue, pages: {} };
  }
  await advanceScan(scan, state, env.NOTION_TOKEN);
  if (!await storeIfUnchanged(env.BUCKET, previewKey, scan, preview?.etag)) return json({ error: "preview-expired" }, 409);
  return json(previewResponse(scan, state));
}
