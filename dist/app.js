const mapGrid = document.querySelector("#map-grid");
const mapPanel = document.querySelector("#map");
const surface = document.querySelector("#map-surface");
const canvas = document.querySelector("#map-lines");
const mapLabels = document.querySelector("#map-labels");
const reading = document.querySelector("#reading");
const readingContent = document.querySelector("#reading-content");
const reset = document.querySelector("#reset");
const loading = document.querySelector("#loading");
const workspace = document.querySelector(".workspace");
const subjectNavigation = document.querySelector("#subject-navigation");
const subjectSource = document.querySelector("#subject-source");
const desktopReader = matchMedia("(min-width: 1121px)");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const rootUrl = "https://app.notion.com/p/3f6bb328bd3e809aad08c7ca6ff4e5c0";
const librarySubjectId = "library-information-science";
const technicalSubjectId = "technical-service";
const subjectDescriptions = {
  [librarySubjectId]: "從機構、學科與資訊服務看圖書館如何連結人與資訊。",
  [technicalSubjectId]: "從資訊組織、兩種目錄學傳統與編目，理解資料如何被找到。"
};

const chapterNames = {
  library: ["壹、圖書館"],
  "library-regulations": ["參、圖書館相關法規"],
  "library-science": ["貳、圖書館學與資訊科學", "A. 圖書館學"],
  concepts: ["貳、圖書館學與資訊科學", "B. 共用概念"],
  "information-science": ["貳、圖書館學與資訊科學", "C. 資訊科學"],
  integration: ["貳、圖書館學與資訊科學", "D. 學科交會與應用"],
  "data-science": ["貳、圖書館學與資訊科學", "E. 資料科學"]
};

const bridgeTitles = {
  1: "機構實務成為研究對象",
  2: "兩門學科在共同問題上交會",
  3: "社區功能落實為居民服務",
  4: "資訊科學與資料科學分工",
  5: "區分概念層次與學科",
  6: "從法條看圖書館與圖書資訊的定義"
};
const edgeTitles = ["", "研究對象", "學科交會", "社區實踐", "服務分工", "概念區分", "法定定義"];
const libraryMapOrder = ["library-regulations", "library", "library-science", "concepts",
  "integration", "information-science", "data-science"];

const groupCards = new Map();
const topicLinks = new Map();
const edgeLinks = new Map();
const mobileBridgeLinks = new Map();
let data;
let groups;
let subjects;
let subjectByGroup;
let pages;
let relations;
let overview;
let topPages;
let crossLinks;
let mapView;
let mobileMapNav;
const historyPositions = new Map();
let activeHistoryEntry;
let historySerial = 0;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function routeLink(href, className, text) {
  const node = element("a", className, text);
  node.href = href;
  node.dataset.route = "";
  return node;
}

function notionLink(url, text = "在 Notion 閱讀完整筆記") {
  const node = element("a", "notion-link", text);
  node.href = url;
  node.target = "_blank";
  node.rel = "noopener";
  return node;
}

function groupUrl(id) {
  return "#group/" + id;
}

function subjectUrl(id) {
  return "#subject/" + id;
}

function noteUrl(id, sectionId) {
  return "#note/" + id + (sectionId ? "/" + sectionId : "");
}

function relationUrl(relation) {
  return "#relation/" + relation.id;
}

function bridgeUrl(number) {
  return "#bridge/" + number;
}

function sectionFor(endpoint) {
  const page = pages.get(endpoint.pageId);
  return page.sections.find(section => section.id === endpoint.sectionId) ??
    page.sync?.sections?.find(section => section.id === endpoint.sectionId);
}

function route() {
  const hash = location.hash.slice(1);
  if (!hash || hash === "reading") return { type: "home" };

  const [type, id, sectionId, remainder] = hash.split("/");
  if (remainder !== undefined) return { type: "missing" };
  if ((type === "subject" || type === "group" && id === technicalSubjectId) && !sectionId && subjects.has(id)) {
    return { type: "subject", id };
  }
  if (type === "group" && !sectionId && groups.has(id)) return { type, id };
  if (type === "note" && pages.has(id) && (!sectionId || sectionFor({pageId: id, sectionId}))) {
    return { type, id, sectionId };
  }
  if (type === "relation" && !sectionId && relations.has(id)) return { type, id };
  if (type === "bridge" && !sectionId && /^[1-9]\d*$/.test(id) && overview.has(Number(id))) {
    return { type, id: Number(id) };
  }
  return { type: "missing" };
}

function pageSubject(id) {
  return subjectByGroup.get(pages.get(id).group);
}

function subjectFor(current) {
  if (current.type === "subject") return subjects.get(current.id);
  if (current.type === "group") return subjectByGroup.get(current.id);
  if (current.type === "note") return pageSubject(current.id);
  if (current.type === "bridge") return subjects.get(librarySubjectId);
  if (current.type === "relation") {
    const link = relations.get(current.id);
    return link.kind === "cross-subject" ? null : pageSubject(link.from.pageId);
  }
  return null;
}

function tag(groupId, label = groups.get(groupId).title) {
  const node = element("span", "tag", label);
  node.dataset.group = groupId;
  return node;
}

function conceptCard(group) {
  const node = element("article", "group-card");
  node.dataset.group = group.id;
  node.style.setProperty("--group-area", group.id);

  const heading = element("h3", "group-title");
  const groupLink = routeLink(groupUrl(group.id), "", group.title);
  heading.append(groupLink);
  node.append(heading, element("p", "group-question", group.question));

  const topics = element("ul", "topic-list");
  for (const page of topPages.filter(page => page.group === group.id)) {
    const item = element("li");
    const link = routeLink(noteUrl(page.id), "topic", page.shortTitle);
    item.append(link);
    topics.append(item);
    topicLinks.set(page.id, link);
  }
  node.append(topics);

  groupCards.set(group.id, { node, groupLink });
  return node;
}

function subjectCard(subject) {
  const node = element("article", "subject-card");
  node.dataset.subject = subject.id;
  const heading = element("h3", "", subject.title);
  const list = element("ul", "subject-groups");
  for (const id of subject.groupIds) {
    const item = element("li");
    item.append(routeLink(groupUrl(id), "", groups.get(id).title));
    list.append(item);
  }
  node.append(heading, element("p", "", subjectDescriptions[subject.id]), list,
    routeLink(subjectUrl(subject.id), "subject-open", "進入" + subject.title + "地圖"));
  return node;
}

function renderSubjectOverview() {
  const board = element("div", "subjects-overview");
  const bridges = element("section", "subject-bridges");
  bridges.append(element("h3", "", "跨科關係"));
  const list = element("ul", "subject-bridge-list");
  for (const link of crossLinks) {
    const card = routeLink(relationUrl(link), "subject-bridge");
    const endpoints = [link.from, link.to].map(endpoint => pages.get(endpoint.pageId).shortTitle);
    card.append(element("strong", "", link.label), element("span", "", endpoints.join(" · ")));
    const item = element("li");
    item.append(card);
    list.append(item);
  }
  bridges.append(list);
  board.append(subjectCard(subjects.get(librarySubjectId)), bridges, subjectCard(subjects.get(technicalSubjectId)));
  mapGrid.append(board);
}

function mapBridges(subject) {
  if (subject.id === librarySubjectId) {
    return [...overview].map(([number, links]) => ({
      href: bridgeUrl(number), title: bridgeTitles[number] ?? links[0].label,
      shortTitle: edgeTitles[number] ?? links[0].label, links
    }));
  }
  return subject.overview.map(id => {
    const link = relations.get(id);
    return { href: relationUrl(link), title: link.label, shortTitle: link.label, links: [link] };
  });
}

function renderScopedMap(subject) {
  const groupIds = subject.id === librarySubjectId
    ? [...new Set([...libraryMapOrder.filter(id => subject.groupIds.includes(id)), ...subject.groupIds])]
    : subject.groupIds;
  mapGrid.append(...groupIds.map(id => conceptCard(groups.get(id))));
  mobileMapNav = element("nav", "mobile-bridges");
  const mobileHeading = element("h3", "mobile-bridges-heading", "跨主題關係");
  mobileHeading.id = "mobile-bridges-heading";
  mobileMapNav.setAttribute("aria-labelledby", mobileHeading.id);
  const mobileList = element("ul", "mobile-bridges-list");
  for (const { href, title, shortTitle, links } of mapBridges(subject)) {
    for (const link of links) {
      const className = subject.id === technicalSubjectId ? "edge-label technical-edge" : "edge-label";
      const node = routeLink(href, className, shortTitle);
      node.setAttribute("aria-label", groups.get(pages.get(link.from.pageId).group).title +
        "與" + groups.get(pages.get(link.to.pageId).group).title + "，" + title);
      mapLabels.append(node);
      edgeLinks.set(link.id, node);
    }
    const groupIds = ["from", "to"].map(side =>
      [...new Set(links.map(link => pages.get(link[side].pageId).group))]);
    const endpoints = groupIds.map(ids => {
      const endpoint = element("span", "mobile-bridge-endpoint");
      endpoint.append(...ids.map(id => tag(id)));
      return endpoint;
    });
    const [from, to] = groupIds.map(ids => ids.map(id => groups.get(id).title).join("、"));
    const relation = links[0].label;
    const node = routeLink(href, "mobile-bridge");
    node.setAttribute("aria-label", `從${from}到${to}，${relation}`);
    node.append(endpoints[0], element("span", "mobile-bridge-relation", relation), endpoints[1]);
    const item = element("li");
    item.append(node);
    mobileList.append(item);
    mobileBridgeLinks.set(href, node);
  }
  mobileMapNav.append(mobileHeading, mobileList);
  surface.before(mobileMapNav);
}

function renderMap(subject) {
  const key = subject?.id ?? "overview";
  if (mapView === key) return;
  mapView = key;
  for (const index of [groupCards, topicLinks, edgeLinks, mobileBridgeLinks]) index.clear();
  mapGrid.replaceChildren();
  mapLabels.replaceChildren();
  mobileMapNav?.remove();
  mobileMapNav = null;
  surface.classList.toggle("is-subject-overview", !subject);
  mapGrid.dataset.subject = key;
  if (subject) renderScopedMap(subject);
  else renderSubjectOverview();

  const scope = document.querySelector("#scope");
  if (subject) {
    const subjectPages = data.pages.filter(page => !page.sync?.removed && subjectByGroup.get(page.group) === subject);
    const topics = subjectPages.filter(page => page.parentId === null).length;
    scope.textContent = subject.groupIds.length + " 個主題群 · " + topics + " 個主題 · " +
      (subjectPages.length - topics) + " 個子頁";
  }
  scope.hidden = !subject;
  // 進入科目後縮小頁首，讓地圖與閱讀區多顯示一些。
  document.querySelector(".page-intro").classList.toggle("is-compact", Boolean(subject));
  document.querySelector("#page-title").textContent = subject ? subject.title + "概念地圖" : "圖書資訊學 × 技術服務";
  document.querySelector("#page-description").textContent = subject ? subjectDescriptions[subject.id] :
    "進入任一科看完整地圖，或沿跨科關係對照原文。";
  document.querySelector("#map-heading").textContent = subject ? subject.title + "全景" : "兩科總覽";
  subjectSource.hidden = !subject;
  if (subject) subjectSource.href = subject.url;
  reset.href = subject ? subjectUrl(subject.id) : "#";
  loading.hidden = true;
}

function bridgeCard(number, links) {
  const node = routeLink(bridgeUrl(number), "bridge-card");
  const tagRow = element("span", "bridge-tags");
  const groupIds = new Set(links.flatMap(link => [pages.get(link.from.pageId).group, pages.get(link.to.pageId).group]));
  tagRow.append(...[...groupIds].map(id => tag(id)));
  node.append(tagRow, element("strong", "", bridgeTitles[number] ?? links[0].label));
  return node;
}

function readingHeader(panel, title, description) {
  const head = element("div", "reading-head");
  const heading = element("h2", "", title);
  heading.tabIndex = -1;
  head.append(heading);
  if (description) head.append(element("p", "", description));
  panel.append(head);
  return head;
}

function renderSubjectHome(panel, subject) {
  readingHeader(panel, "跨群關係", "點一條關聯，查看兩端的小節與原文。");
  if (subject.id === technicalSubjectId) {
    pathList(panel, "章節之間", subject.overview.map(id => relations.get(id)));
    return;
  }
  const list = element("ul", "bridge-list");
  for (const [number, links] of overview) {
    const item = element("li");
    item.append(bridgeCard(number, links));
    list.append(item);
  }
  panel.append(list);
}

function relatedLinks(predicate) {
  return data.relations.filter(predicate);
}

function noteRelations(pageId) {
  return relatedLinks(link => link.from.pageId === pageId || link.to.pageId === pageId);
}

function topPageId(id) {
  let page = pages.get(id);
  while (page.parentId) page = pages.get(page.parentId);
  return page.id;
}

function forestTopicsForLinks(links) {
  return [...new Set(links.flatMap(link => [link.from, link.to])
    .map(endpoint => topPageId(endpoint.pageId)).filter(id => topicLinks.has(id)))];
}

function pathCard(link) {
  const node = routeLink(relationUrl(link), "path-card");
  const fromPage = pages.get(link.from.pageId);
  const toPage = pages.get(link.to.pageId);
  const path = element("div", "path-topics");
  const fromTitle = fromPage.id === toPage.id ? sectionFor(link.from).title : fromPage.shortTitle;
  const toTitle = fromPage.id === toPage.id ? sectionFor(link.to).title : toPage.shortTitle;
  path.append(fromTitle, element("span", "", link.kind === "sequence" ? " → " : " ／ "), toTitle);
  node.append(element("strong", "", link.label), path);
  return node;
}

function pathList(panel, title, links, headingTag = "h3", className = "") {
  if (!links.length) return;
  const section = element("section", "reading-links");
  if (className) section.classList.add(className);
  section.append(element(headingTag, "", title));
  const list = element("ul", "path-list");
  for (const link of links) {
    const item = element("li");
    item.append(pathCard(link));
    list.append(item);
  }
  section.append(list);
  panel.append(section);
}

function readingLinkList(links) {
  const list = element("ul", "reading-note-links");
  for (const { label, href, current } of links) {
    const item = element("li");
    const link = routeLink(href, "note-link", label);
    if (current) link.setAttribute("aria-current", "location");
    item.append(link);
    list.append(item);
  }
  return list;
}

function noteLinks(notes) {
  return notes.map(page => ({ label: page.title, href: noteUrl(page.id) }));
}

function noteList(panel, title, notes) {
  if (!notes.length) return;
  const section = element("section", "reading-links");
  section.append(element("h3", "", title), readingLinkList(noteLinks(notes)));
  panel.append(section);
}

function sequencePaths(links, endpointKey) {
  const outgoing = new Map();
  const incomingCount = new Map();
  for (const link of links) {
    const from = endpointKey(link.from);
    const to = endpointKey(link.to);
    if (!outgoing.has(from)) outgoing.set(from, []);
    outgoing.get(from).push(link);
    incomingCount.set(to, (incomingCount.get(to) ?? 0) + 1);
  }

  // Keep continuous runs together. Branches and merges begin separate paths.
  const remaining = new Set(links);
  const paths = [];
  function addPath(first) {
    const path = [];
    let link = first;
    while (remaining.delete(link)) {
      path.push(link);
      const to = endpointKey(link.to);
      const next = outgoing.get(to);
      if (next?.length !== 1 || incomingCount.get(to) !== 1) break;
      link = next[0];
    }
    if (path.length) paths.push(path);
  }
  for (const link of links) {
    const from = endpointKey(link.from);
    if (incomingCount.get(from) !== 1 || outgoing.get(from).length !== 1) addPath(link);
  }
  for (const link of remaining) addPath(link);
  return paths;
}

function renderGroupSequences(panel, links) {
  if (!links.length) return;
  const betweenPages = links.filter(link => link.from.pageId !== link.to.pageId);
  const withinPages = links.filter(link => link.from.pageId === link.to.pageId);
  const paths = [
    ...sequencePaths(betweenPages, endpoint => endpoint.pageId),
    ...sequencePaths(withinPages, endpoint => endpoint.pageId + "/" + endpoint.sectionId)
  ];
  const section = element("section", "reading-links group-sequences");
  section.append(element("h3", "", "群內閱讀順序"));
  for (const path of paths) {
    const list = element("ol", "sequence-path");
    const first = path[0].from;
    const withinPage = first.pageId === path[0].to.pageId;
    const titleFor = endpoint => withinPage ? sectionFor(endpoint).title : pages.get(endpoint.pageId).shortTitle;
    const start = element("li", "sequence-step");
    start.append(routeLink(noteUrl(first.pageId, withinPage ? first.sectionId : undefined), "note-link", titleFor(first)));
    list.append(start);
    for (const link of path) {
      const step = element("li", "sequence-step");
      const action = routeLink(relationUrl(link), "path-card");
      action.append(element("strong", "", titleFor(link.to)), element("span", "path-topics", link.label));
      step.append(action);
      list.append(step);
    }
    section.append(list);
  }
  panel.append(section);
}

function renderGroup(panel, groupId) {
  const group = groups.get(groupId);
  const links = relatedLinks(link => [link.from, link.to].some(endpoint => pages.get(endpoint.pageId).group === groupId));
  const crossSubjectLinks = links.filter(link => link.kind === "cross-subject");
  readingHeader(panel, group.title, group.summary);
  const internal = link => [link.from, link.to].every(endpoint => pages.get(endpoint.pageId).group === groupId);
  const local = links.filter(internal);
  renderGroupSequences(panel, local.filter(link => link.kind === "sequence"));
  pathList(panel, "群內延伸", local.filter(link => link.kind !== "sequence"));
  pathList(panel, "與其他群的關係", links.filter(link => !internal(link) && link.kind !== "cross-subject"));
  pathList(panel, "跨科關係", crossSubjectLinks, "h3", "cross-subject-links");
  noteList(panel, "主題", topPages.filter(page => page.group === groupId));
}

function renderExtra(extra) {
  if (extra.type === "image") {
    const image = element("img", "extra-image");
    image.src = extra.src;
    image.alt = extra.alt;
    image.loading = "lazy";
    return image;
  }
  const wrapper = element("div", "extra-table");
  wrapper.tabIndex = 0;
  wrapper.setAttribute("role", "region");
  wrapper.setAttribute("aria-label", "筆記表格");
  const table = element("table");
  const head = table.createTHead().insertRow();
  for (const header of extra.headers) {
    const cell = element("th", "", header);
    cell.scope = "col";
    head.append(cell);
  }
  const body = table.createTBody();
  for (const values of extra.rows) {
    const row = body.insertRow();
    for (const value of values) row.insertCell().textContent = value;
  }
  wrapper.append(table);
  return wrapper;
}

function noteSection(section, selected) {
  const node = element("section", "reading-section");
  node.id = "section-" + section.id;
  node.classList.toggle("is-target", selected);
  const heading = element("h3", "", section.title);
  heading.tabIndex = -1;
  node.append(heading, element("p", "section-guide", section.guide), element("blockquote", "", section.quote));
  if (section.extra) node.append(...section.extra.map(renderExtra));
  return node;
}

function contextStep(caption, links, direction) {
  const step = element("li", "context-step");
  step.append(element("span", "context-kicker", caption));
  for (const link of links) {
    const other = pages.get(link[direction].pageId);
    const action = routeLink(relationUrl(link), "path-card");
    action.append(element("strong", "", other.shortTitle), element("span", "path-topics", link.label));
    step.append(action);
  }
  return step;
}

function contextRelations(context, page, title, links, className = "") {
  if (!links.length) return;
  const section = element("section", "reading-links");
  if (className) section.classList.add(className);
  section.append(element("h4", "", title));
  const list = element("ul", "path-list");
  for (const link of links) {
    const other = pages.get((link.from.pageId === page.id ? link.to : link.from).pageId);
    const action = routeLink(relationUrl(link), "path-card");
    const subjectLabel = link.kind === "cross-subject" ? pageSubject(other.id).title : undefined;
    action.append(tag(other.group, subjectLabel),
      element("strong", "", link.label), element("div", "path-topics", other.shortTitle));
    const item = element("li");
    item.append(action);
    list.append(item);
  }
  section.append(list);
  context.append(section);
}

const contextPreferenceKey = "study-map.note-context-collapsed";

function contextCollapsed() {
  try {
    return localStorage.getItem(contextPreferenceKey) === "1";
  } catch {
    return false;
  }
}

function rememberContextCollapsed(collapsed) {
  try {
    if (collapsed) localStorage.setItem(contextPreferenceKey, "1");
    else localStorage.removeItem(contextPreferenceKey);
  } catch {
    // 無法儲存偏好時，仍可在這一頁收合。
  }
}

function renderNoteContext(panel, page, links) {
  const cited = (data.notionLinks ?? []).filter(link => link.fromPageId === page.id).map(link => pages.get(link.toPageId));
  const citing = (data.notionLinks ?? []).filter(link => link.toPageId === page.id).map(link => pages.get(link.fromPageId));
  if (!links.length && !cited.length && !citing.length) return;
  const context = element("details", "note-context");
  context.open = !contextCollapsed();
  const contextTitle = element("summary");
  contextTitle.append(element("h3", "", "本頁脈絡"));
  context.append(contextTitle);
  // 只記錄使用者親自點選的收合；返回上一頁時還原的狀態不寫入偏好。
  contextTitle.addEventListener("click", () => rememberContextCollapsed(context.open));
  const withinGroup = link => [link.from, link.to].every(endpoint => pages.get(endpoint.pageId).group === page.group);
  const mainSequence = links.filter(link => withinGroup(link) && link.kind === "sequence" && link.from.pageId !== link.to.pageId);
  const incoming = mainSequence.filter(link => link.to.pageId === page.id);
  const outgoing = mainSequence.filter(link => link.from.pageId === page.id);
  if (incoming.length || outgoing.length) {
    const track = element("ol", "context-sequence");
    if (incoming.length) track.append(contextStep("先讀", incoming, "from"));
    const current = element("li", "context-step");
    current.setAttribute("aria-current", "location");
    current.append(element("span", "context-kicker", "目前位置"), element("strong", "", page.shortTitle));
    track.append(current);
    if (outgoing.length) track.append(contextStep("接著讀", outgoing, "to"));
    context.append(track);
  }

  const extensions = links.filter(link => withinGroup(link) && !mainSequence.includes(link));
  pathList(context, "同群延伸", extensions, "h4");

  contextRelations(context, page, "跨科關係",
    links.filter(link => link.kind === "cross-subject"), "cross-subject-links");
  contextRelations(context, page, "跨群關係",
    links.filter(link => !withinGroup(link) && link.kind !== "cross-subject"));
  for (const [title, linked] of [["Notion 原文連到", cited], ["Notion 原文引用這頁", citing]]) {
    const notes = linked.filter(note => note && !note.sync?.removed);
    if (!notes.length) continue;
    const section = element("section", "reading-links");
    section.append(element("h4", "", title), readingLinkList(notes.map(note => ({
      label: note.shortTitle + (pageSubject(note.id) === pageSubject(page.id) ? "" : " · " + pageSubject(note.id).title),
      href: noteUrl(note.id)
    }))));
    context.append(section);
  }
  panel.append(context);
}

function readingDisclosure(title, links) {
  const detail = element("details", "reading-disclosure");
  detail.append(element("summary", "", title), readingLinkList(links));
  return detail;
}

function renderNote(panel, pageId, sectionId) {
  const page = pages.get(pageId);
  const crumbs = element("div", "chapter-path");
  const subject = pageSubject(pageId);
  crumbs.append(routeLink(subjectUrl(subject.id), "", subject.title), element("span", "", "／"));
  const [chapter, subsection] = page.sourceChapter ? [page.sourceChapter]
    : chapterNames[page.group] ?? [groups.get(page.group).chapter];
  if (subsection) crumbs.append(chapter, element("span", "", "／"));
  crumbs.append(routeLink(groupUrl(page.group), "", subsection ?? chapter));
  const ancestors = [];
  for (let ancestor = pages.get(page.parentId); ancestor; ancestor = pages.get(ancestor.parentId)) {
    ancestors.unshift(ancestor);
  }
  for (const parent of ancestors) {
    crumbs.append(element("span", "", "／"), routeLink(noteUrl(parent.id), "", parent.shortTitle));
  }
  panel.append(crumbs);
  const header = readingHeader(panel, page.title, page.guide);
  header.append(notionLink(page.url));
  if (page.sync?.needsReview) header.append(element("p", "sync-notice", page.sync.removed
    ? "此頁已移出 Notion 同步範圍，以下保留原筆記供核對。"
    : page.sync.imported ? "這是從 Notion 匯入的筆記，導讀與關聯待整理。"
    : "Notion 筆記有更新，原導讀、引文及關聯待複核。"));

  const links = noteRelations(pageId);
  renderNoteContext(panel, page, links);
  const disclosures = element("div", "reading-disclosures");
  disclosures.append(readingDisclosure("小節目錄", page.sections.map(section => ({
    label: section.title,
    href: noteUrl(pageId, section.id),
    current: section.id === sectionId
  }))));
  const children = data.pages.filter(child => child.parentId === pageId && !child.sync?.removed);
  const syncedSections = page.sync?.sections ?? [];
  if (syncedSections.length) disclosures.append(readingDisclosure("Notion 更新小節", syncedSections.map(section => ({
    label: section.title, href: noteUrl(pageId, section.id), current: section.id === sectionId
  }))));
  if (children.length) disclosures.append(readingDisclosure("子頁", noteLinks(children)));
  panel.append(disclosures);

  if (syncedSections.length) {
    const syncContent = element("div", "synced-note");
    syncContent.append(element("h3", "", "Notion 更新內容"));
    for (const section of syncedSections) syncContent.append(noteSection(section, section.id === sectionId));
    panel.append(syncContent);
  }
  for (const section of page.sections) {
    const selected = section.id === sectionId;
    panel.append(noteSection(section, selected));
    if (selected) {
      const targeted = links.filter(link => [link.from, link.to].some(endpoint =>
        endpoint.pageId === pageId && endpoint.sectionId === sectionId));
      pathList(panel, "這一節的關係", targeted);
    }
  }
}

function endOfRelation(endpoint, isCrossSubject) {
  const page = pages.get(endpoint.pageId);
  const section = sectionFor(endpoint);
  const node = element("section", "relation-endpoint");
  const subjectLabel = isCrossSubject ? pageSubject(page.id).title : undefined;
  node.append(tag(page.group, subjectLabel), element("h3", "", page.shortTitle), element("h4", "", section.title),
    element("p", "section-guide", section.guide), element("blockquote", "", section.quote));
  const links = element("div", "endpoint-links");
  links.append(routeLink(noteUrl(page.id, section.id), "notion-link", "閱讀此小節"),
    notionLink(page.url, "Notion 原頁"));
  node.append(links);
  return node;
}

function renderRelation(panel, links, title) {
  readingHeader(panel, title);
  if (links.some(link => link.needsReview)) {
    panel.append(element("p", "sync-notice", "相關的 Notion 筆記有更新，這條關聯與下方引文待複核。"));
  }
  const summary = element("div", "relation-details");
  for (const description of new Set(links.map(link => link.description))) {
    summary.append(element("p", "", description));
  }
  const evidence = new Set(links.map(link => link.evidence === "explicit" ? "筆記明示" : "導讀整理"));
  summary.append(element("p", "evidence", [...evidence].join("、")));
  panel.append(summary);

  const endpoints = new Map();
  for (const link of links) {
    for (const endpoint of [link.from, link.to]) {
      endpoints.set(endpoint.pageId + "/" + endpoint.sectionId, endpoint);
    }
  }
  const isCrossSubject = links.some(link => link.kind === "cross-subject");
  panel.append(...[...endpoints.values()].map(endpoint => endOfRelation(endpoint, isCrossSubject)));
}

function renderReading(current, subject) {
  reading.hidden = current.type === "home";
  if (reading.hidden) {
    readingContent.replaceChildren();
    return;
  }
  const panel = element("div", "reading-inner");
  if (current.type !== "home" || activeHistoryEntry.hasPrevious) {
    const actions = element("div", "reading-actions");
    if (activeHistoryEntry.hasPrevious) {
      const back = element("button", "map-return", "回到上一頁");
      back.type = "button";
      back.dataset.historyBack = "";
      back.addEventListener("click", () => history.back());
      actions.append(back);
    }
    if (current.type !== "home") {
      const showMap = element("button", "map-return", "回到地圖位置");
      showMap.type = "button";
      showMap.dataset.mapReturn = "";
      showMap.addEventListener("click", returnToMap);
      actions.append(showMap);
    }
    panel.append(actions);
  }

  if (current.type === "subject") renderSubjectHome(panel, subject);
  else if (current.type === "group") renderGroup(panel, current.id);
  else if (current.type === "note") renderNote(panel, current.id, current.sectionId);
  else if (current.type === "relation") {
    const link = relations.get(current.id);
    renderRelation(panel, [link], link.label);
  } else if (current.type === "bridge") {
    const links = overview.get(current.id);
    renderRelation(panel, links, bridgeTitles[current.id] ?? links[0].label);
  }
  else readingHeader(panel, "找不到這個位置", "可以從兩科總覽或科目地圖重新進入筆記。");

  readingContent.replaceChildren(panel);
}

function markMap(current, subject) {
  const selectedGroups = new Set();
  const selectedTopics = new Set();
  let focusLinks = [];
  if (current.type === "group") {
    selectedGroups.add(current.id);
    focusLinks = relatedLinks(link => [link.from, link.to].some(endpoint => pages.get(endpoint.pageId).group === current.id));
  } else if (current.type === "note") {
    selectedGroups.add(pages.get(current.id).group);
    selectedTopics.add(topPageId(current.id));
    focusLinks = noteRelations(current.id);
  } else if (current.type === "relation") {
    focusLinks = [relations.get(current.id)];
  } else if (current.type === "bridge") {
    focusLinks = overview.get(current.id);
  }

  const relatedGroups = new Set();
  const relatedTopics = new Set();
  for (const link of focusLinks) {
    for (const endpoint of [link.from, link.to]) {
      const page = pages.get(endpoint.pageId);
      relatedGroups.add(page.group);
      relatedTopics.add(topPageId(page.id));
    }
  }
  if (current.type === "relation" || current.type === "bridge") {
    for (const group of relatedGroups) selectedGroups.add(group);
  }

  for (const [id, { node, groupLink }] of groupCards) {
    node.classList.toggle("is-selected", selectedGroups.has(id));
    node.classList.toggle("is-related", relatedGroups.has(id));
    if (current.type === "group" && id === current.id) groupLink.setAttribute("aria-current", "location");
    else groupLink.removeAttribute("aria-current");
  }
  for (const [id, node] of topicLinks) {
    node.classList.toggle("is-related", relatedTopics.has(id));
    if (selectedTopics.has(id)) node.setAttribute("aria-current", "location");
    else node.removeAttribute("aria-current");
  }
  const focusIds = new Set(focusLinks.map(link => link.id));
  for (const [id, node] of edgeLinks) {
    const link = relations.get(id);
    const currentEdge = current.type === "bridge" && link.overviewGroup === current.id ||
      current.type === "relation" && id === current.id;
    node.classList.toggle("is-current", currentEdge);
    node.classList.toggle("is-muted", focusLinks.length > 0 && !focusIds.has(id));
    if (currentEdge) node.setAttribute("aria-current", "location");
    else node.removeAttribute("aria-current");
  }
  const selectedLink = current.type === "bridge" ? bridgeUrl(current.id)
    : current.type === "relation" ? relationUrl(relations.get(current.id)) : null;
  for (const [href, node] of mobileBridgeLinks) {
    if (href === selectedLink) node.setAttribute("aria-current", "location");
    else node.removeAttribute("aria-current");
  }
  for (const node of mapGrid.querySelectorAll(".subject-bridge")) {
    if (node.getAttribute("href") === selectedLink) node.setAttribute("aria-current", "location");
    else node.removeAttribute("aria-current");
  }
  const activeTab = subject ? subjectUrl(subject.id) : "#";
  for (const node of subjectNavigation.querySelectorAll("a")) {
    if (node.getAttribute("href") === activeTab) node.setAttribute("aria-current", "location");
    else node.removeAttribute("aria-current");
  }
  reset.hidden = !subject || current.type === "subject";
  drawEdges();
}

function boxInMap(groupId, origin) {
  const bounds = groupCards.get(groupId).node.getBoundingClientRect();
  return { left: bounds.left - origin.left, top: bounds.top - origin.top, width: bounds.width, height: bounds.height };
}

function edgePath(a, b) {
  if (Math.abs(a.top - b.top) < 4) {
    const forward = a.left < b.left;
    const y = a.top + Math.min(a.height, b.height) * .42;
    return { x1: forward ? a.left + a.width : a.left, y1: y, x2: forward ? b.left : b.left + b.width, y2: y };
  }
  if (Math.abs(a.left - b.left) < 4) {
    const down = a.top < b.top;
    const x = a.left + a.width / 2;
    return { x1: x, y1: down ? a.top + a.height : a.top, x2: x, y2: down ? b.top : b.top + b.height };
  }
  const [upper, lower] = a.top < b.top ? [a, b] : [b, a];
  const fromLeft = upper.left < lower.left;
  return {
    x1: upper.left + upper.width * (fromLeft ? .78 : .26), y1: upper.top + upper.height,
    x2: lower.left + lower.width * (fromLeft ? .21 : .81), y2: lower.top, curved: true
  };
}

function drawEdges() {
  if (getComputedStyle(canvas).display === "none") return;
  const origin = surface.getBoundingClientRect();
  if (!origin.width || !origin.height) return;
  const scale = window.devicePixelRatio || 1;
  canvas.width = Math.round(origin.width * scale);
  canvas.height = Math.round(origin.height * scale);
  canvas.style.width = origin.width + "px";
  canvas.style.height = origin.height + "px";
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(scale, scale);
  ctx.lineWidth = 1.7;
  for (const [id, label] of edgeLinks) {
    const link = relations.get(id);
    const a = boxInMap(pages.get(link.from.pageId).group, origin);
    const b = boxInMap(pages.get(link.to.pageId).group, origin);
    const path = edgePath(a, b);
    const centerX = (path.x1 + path.x2) / 2;
    const centerY = (path.y1 + path.y2) / 2;
    ctx.beginPath();
    ctx.moveTo(path.x1, path.y1);
    if (path.curved) ctx.bezierCurveTo(path.x1, centerY, path.x2, centerY, path.x2, path.y2);
    else ctx.lineTo(path.x2, path.y2);
    ctx.strokeStyle = label.classList.contains("is-current") ? "#23563f"
      : label.classList.contains("is-muted") ? "#a9b9af" : "#779486";
    ctx.stroke();
    label.style.left = centerX + "px";
    label.style.top = centerY + "px";
  }
}

function visible(node) {
  return Boolean(node?.getClientRects().length);
}

function focusAddress(node) {
  if (!(node instanceof HTMLElement) || node === document.body) return null;
  const scope = node.closest("[id]");
  if (scope === node) return { scope: scope.id };
  const href = node.getAttribute("href");
  const peers = [...(scope ?? document).getElementsByTagName(node.localName)]
    .filter(peer => peer.getAttribute("href") === href);
  return { scope: scope?.id, tag: node.localName, href, index: peers.indexOf(node) };
}

function addressedElement(address) {
  if (!address) return null;
  const scope = address.scope ? document.getElementById(address.scope) : document;
  if (!scope || !address.tag) return scope;
  return [...scope.getElementsByTagName(address.tag)]
    .filter(node => node.getAttribute("href") === address.href)[address.index];
}

function returnToMap() {
  const current = route();
  const relation = current.type === "relation" ? relations.get(current.id) : null;
  const href = current.type === "bridge" ? bridgeUrl(current.id)
    : relation?.overviewGroup ? bridgeUrl(relation.overviewGroup)
    : relation ? relationUrl(relation) : null;
  let target;
  if (current.type === "note") target = topicLinks.get(topPageId(current.id));
  if (current.type === "group") target = groupCards.get(current.id)?.groupLink;
  if (href) {
    const origin = addressedElement(activeHistoryEntry.mapOrigin);
    target = visible(origin) && origin.getAttribute("href") === href ? origin
      : [...mapPanel.querySelectorAll("a[data-route]")].find(node => node.getAttribute("href") === href && visible(node));
  }
  if (!target && relation) {
    const endpoints = forestTopicsForLinks([relation]);
    const originTopic = activeHistoryEntry.originTopic;
    target = topicLinks.get(endpoints.includes(originTopic) ? originTopic : endpoints[0]);
  }
  (target ?? mapPanel).focus({ preventScroll: true });
  (target ?? mapPanel).scrollIntoView({ block: target ? "center" : "start" });
}

function newHistoryEntry(hash) {
  return { id: `${performance.timeOrigin}:${++historySerial}`, hash, hasPrevious: false };
}

function rememberPosition(trigger) {
  if (!activeHistoryEntry) return;
  const position = {
    pageY: window.scrollY,
    readerY: reading.scrollTop,
    twoPane: desktopReader.matches,
    focus: focusAddress(trigger ?? document.activeElement),
    disclosures: [...readingContent.querySelectorAll("details")].map(node => node.open),
  };
  historyPositions.set(activeHistoryEntry.id, position);
  if (history.state?.studyMap?.id === activeHistoryEntry.id) {
    history.replaceState({ ...history.state, studyMap: { ...activeHistoryEntry, position } }, "");
  }
}

function positionReading(current, { viaClick, keyboard, position } = {}) {
  const target = current.sectionId ? document.getElementById("section-" + current.sectionId) : null;
  const heading = target?.querySelector("h3") ?? readingContent.querySelector("h2");
  if (position) {
    for (const [index, node] of [...readingContent.querySelectorAll("details")].entries()) {
      if (typeof position.disclosures[index] === "boolean") node.open = position.disclosures[index];
    }
    if (position.twoPane === desktopReader.matches) {
      window.scrollTo({ top: position.pageY, behavior: "instant" });
      if (position.twoPane) reading.scrollTo({ top: position.readerY, behavior: "instant" });
      const focused = addressedElement(position.focus);
      if (visible(focused)) focused.focus({ preventScroll: true });
      return;
    }
  }

  const behavior = viaClick && !keyboard && !reduceMotion.matches ? "smooth" : "instant";
  const mapEntry = current.type === "home" || current.type === "subject";
  if (mapEntry) {
    if (viaClick) mapPanel.scrollIntoView({ block: "start", behavior });
    if (current.type === "subject" && desktopReader.matches) reading.scrollTo({ top: 0, behavior: "instant" });
  } else if (desktopReader.matches) {
    const actions = readingContent.querySelector(".reading-actions");
    const stickyHeight = actions && getComputedStyle(actions).position === "sticky" ? actions.offsetHeight : 0;
    const top = target ? target.getBoundingClientRect().top - reading.getBoundingClientRect().top +
      reading.scrollTop - stickyHeight - 12 : 0;
    reading.scrollTo({ top, behavior: "instant" });
  } else {
    (target ?? reading).scrollIntoView({ block: "start", behavior });
  }
  if (keyboard || position?.focus) {
    const focused = mapEntry ? mapPanel : heading;
    focused?.focus({ preventScroll: true });
  }
}

function renderLocation({ viaClick = false, keyboard = false, restore = false } = {}) {
  let entry = history.state?.studyMap;
  if (entry?.hash !== location.hash) {
    entry = newHistoryEntry(location.hash);
    history.replaceState({ ...history.state, studyMap: entry }, "");
  }
  const current = route();
  if (entry.id === activeHistoryEntry?.id) {
    if (viaClick) positionReading(current, { viaClick, keyboard });
    return;
  }
  activeHistoryEntry = entry;
  const subject = subjectFor(current);
  workspace.classList.toggle("is-subject-overview", current.type === "home");
  renderMap(subject);
  renderReading(current, subject);
  markMap(current, subject);
  const skipLink = document.querySelector(".skip-link");
  skipLink.href = reading.hidden ? "#map" : "#reading";
  skipLink.textContent = reading.hidden ? "跳到兩科總覽" : "跳到閱讀區";
  const position = restore ? historyPositions.get(entry.id) ?? entry.position : null;
  positionReading(current, { viaClick, keyboard, position });
}

function installNavigation() {
  history.scrollRestoration = "manual";
  document.querySelector(".skip-link").addEventListener("click", event => {
    event.preventDefault();
    const target = reading.hidden ? mapPanel : reading;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start" });
  });
  reset.dataset.route = "";
  document.querySelector(".brand").dataset.route = "";
  document.addEventListener("click", event => {
    const target = event.target.closest("a[data-route]");
    if (!target || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const href = target.getAttribute("href");
    const next = href === "#" ? "" : href;
    if (location.hash !== next) {
      rememberPosition(target);
      const current = route();
      const entry = {
        ...newHistoryEntry(next),
        hasPrevious: true,
        mapOrigin: mapPanel.contains(target) ? focusAddress(target) : null,
        originTopic: current.type === "note" ? topPageId(current.id) : null,
      };
      history.pushState({ studyMap: entry }, "", next || location.pathname + location.search);
    }
    renderLocation({ viaClick: true, keyboard: event.detail === 0 });
  });
  const traverse = () => {
    if (history.state?.studyMap?.id === activeHistoryEntry?.id && location.hash === activeHistoryEntry?.hash) return;
    rememberPosition();
    renderLocation({ restore: true });
  };
  window.addEventListener("popstate", traverse);
  window.addEventListener("hashchange", traverse);
  window.addEventListener("pagehide", () => rememberPosition());
}

const searchLimit = 30;

function searchText(value) {
  return value.normalize("NFKC").toLowerCase();
}

function buildSearchIndex() {
  const entries = [];
  for (const page of data.pages) {
    if (page.sync?.removed) continue;
    const pageTitle = searchText(page.title);
    entries.push({ page, pageTitle, title: "", body: searchText(page.guide ?? ""), raw: page.guide ?? "" });
    for (const section of [...page.sections, ...(page.sync?.sections ?? [])]) {
      const raw = [section.guide, section.quote].filter(Boolean).join("\n");
      entries.push({ page, section, pageTitle, title: searchText(section.title), body: searchText(raw), raw });
    }
  }
  return entries;
}

function searchSnippet(raw, terms) {
  const text = raw.replace(/\s+/g, " ").trim();
  const folded = searchText(text);
  // NFKC 可能改變字數；長度不同時不標示位置，只顯示開頭。
  const aligned = folded.length === text.length;
  const first = aligned ? Math.min(...terms.map(term => folded.indexOf(term)).filter(index => index >= 0), Infinity) : Infinity;
  const start = Number.isFinite(first) ? Math.max(0, first - 18) : 0;
  const piece = text.slice(start, start + 78);
  const node = element("span", "search-snippet");
  if (start > 0) node.append("…");
  if (!aligned) {
    node.append(piece);
  } else {
    const foldedPiece = folded.slice(start, start + 78);
    let cursor = 0;
    while (cursor < piece.length) {
      const hit = terms.map(term => ({ at: foldedPiece.indexOf(term, cursor), length: term.length }))
        .filter(match => match.at >= 0).sort((a, b) => a.at - b.at || b.length - a.length)[0];
      if (!hit) break;
      node.append(piece.slice(cursor, hit.at), element("mark", "", piece.slice(hit.at, hit.at + hit.length)));
      cursor = hit.at + hit.length;
    }
    node.append(piece.slice(cursor));
  }
  if (start + 78 < text.length) node.append("…");
  return node;
}

function installSearch() {
  const box = document.querySelector("#site-search");
  const input = document.querySelector("#search-input");
  const panel = document.querySelector("#search-results");
  const status = document.querySelector("#search-status");
  const list = document.querySelector("#search-list");
  if (!box || !input || !panel || !status || !list) return;
  let index;

  function close() {
    panel.hidden = true;
  }

  function search() {
    const terms = searchText(input.value).split(/\s+/).filter(Boolean);
    list.replaceChildren();
    if (!terms.length) {
      close();
      return;
    }
    index ??= buildSearchIndex();
    const matches = [];
    for (const entry of index) {
      // 每個詞都要出現；小節至少要有一個詞出現在自己的標題或內文，避免整頁的小節全部列出。
      let score = 0;
      let own = !entry.section;
      for (const term of terms) {
        const inOwn = entry.title.includes(term) ? 3 : entry.body.includes(term) ? 1 : 0;
        const inPage = entry.pageTitle.includes(term) ? (entry.section ? 1 : 4) : 0;
        if (!inOwn && !inPage) {
          score = 0;
          break;
        }
        if (inOwn) own = true;
        score += Math.max(inOwn, inPage);
      }
      if (score && own) matches.push({ entry, score });
    }
    matches.sort((a, b) => b.score - a.score);
    for (const { entry } of matches.slice(0, searchLimit)) {
      const { page, section } = entry;
      const link = routeLink(noteUrl(page.id, section?.id), "search-result");
      link.append(element("span", "search-path", pageSubject(page.id).title + " · " + page.shortTitle),
        element("strong", "", section ? section.title : page.title));
      if (entry.raw) link.append(searchSnippet(entry.raw, terms));
      const item = element("li");
      item.append(link);
      list.append(item);
    }
    status.textContent = !matches.length ? "找不到符合的筆記。"
      : matches.length > searchLimit ? "找到 " + matches.length + " 筆，顯示前 " + searchLimit + " 筆。"
      : "找到 " + matches.length + " 筆。";
    panel.hidden = false;
    panel.scrollTop = 0;
  }

  input.addEventListener("input", event => {
    if (!event.isComposing) search();
  });
  input.addEventListener("compositionend", search);
  input.addEventListener("focus", () => {
    if (input.value.trim()) search();
  });
  box.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if (event.key === "Escape") {
      if (panel.hidden) input.value = "";
      close();
      input.focus();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" || panel.hidden) return;
    const links = [...list.querySelectorAll("a")];
    if (!links.length) return;
    event.preventDefault();
    const current = links.indexOf(document.activeElement);
    const next = event.key === "ArrowDown" ? current + 1 : current - 1;
    if (next < 0) input.focus();
    else links[Math.min(next, links.length - 1)].focus();
  });
  list.addEventListener("click", event => {
    if (event.target.closest("a")) close();
  });
  document.addEventListener("pointerdown", event => {
    if (!box.contains(event.target)) close();
  });
}

async function start() {
  try {
    const response = await fetch("./data.json", { cache: "no-cache" });
    if (!response.ok) throw new Error("HTTP " + response.status);
    data = await response.json();
    groups = new Map(data.groups.map(group => [group.id, group]));
    subjects = new Map(data.subjects.map(subject => [subject.id, subject]));
    subjectByGroup = new Map(data.subjects.flatMap(subject => subject.groupIds.map(id => [id, subject])));
    pages = new Map(data.pages.map(page => [page.id, page]));
    relations = new Map(data.relations.map(link => [link.id, link]));
    const overviewLinks = data.relations.filter(link => link.kind === "overview");
    const overviewGroups = [...new Set(overviewLinks.map(link => link.overviewGroup))].sort((a, b) => a - b);
    overview = new Map(overviewGroups.map(number =>
      [number, overviewLinks.filter(link => link.overviewGroup === number)]));
    topPages = data.pages.filter(page => page.parentId === null && !page.sync?.removed);
    crossLinks = data.relations.filter(link => link.kind === "cross-subject");
    subjectNavigation.append(routeLink("#", "subject-tab", "兩科總覽"), ...data.subjects.map(subject =>
      routeLink(subjectUrl(subject.id), "subject-tab", subject.title)));
    subjectNavigation.hidden = false;
    installNavigation();
    installSearch();
    new ResizeObserver(drawEdges).observe(surface);
    window.addEventListener("resize", drawEdges);
    renderLocation();
    if (data.syncInfo?.storageUnavailable) {
      document.querySelector(".page-intro").after(element("p", "sync-notice", "暫時無法讀取同步結果，目前顯示最近發布的版本。"));
    }
  } catch (error) {
    console.error(error);
    loading.hidden = false;
    loading.textContent = "概念地圖暫時無法載入。";
    loading.append(" ", notionLink(rootUrl, "開啟 Notion 筆記"));
  }
}
start();
