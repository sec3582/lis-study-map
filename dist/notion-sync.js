const dialog = document.querySelector("#sync-dialog");
const openButton = document.querySelector("#sync-open");
const closeButton = document.querySelector("#sync-close");
const retryButton = document.querySelector("#sync-retry");
const applyButton = document.querySelector("#sync-apply");
const statusText = document.querySelector("#sync-status");
const results = document.querySelector("#sync-results");

const labels = {
  added: "新增", modified: "修改", removed: "移出筆記範圍", review: "首次比對待複核", unclassified: "章節未辨識"
};
const messages = {
  "notion-401": "Notion 驗證失敗。請確認網站的 NOTION_TOKEN 仍有效。",
  "notion-403": "Notion 拒絕讀取。請確認連線開啟了「讀取內容」權限。",
  "notion-404": "有筆記無法讀取。請確認兩科的根頁面與相關子頁已授權。",
  "notion-429": "Notion 目前限制請求次數，請稍候再繼續檢查。",
  "notion-incomplete": "Notion 回傳的筆記不完整，請確認相關子頁的存取權限。",
  "notes-heading-missing": "找不到根頁面的「筆記」標題，請確認 Notion 目錄結構。",
  "notes-index-empty": "兩科至少有一科的「筆記」區讀不到任何子頁，沒有匯入變更。",
  "preview-expired": "這份預覽已失效，請重新檢查。",
  "sync-not-configured": "網站尚未完成 Notion 同步設定。"
};
let controller;
let previewId;
let applying = false;
let imported = false;

async function request(path, payload) {
  const response = await fetch(path, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload), signal: controller.signal
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error || "sync-failed");
  return result;
}

function showError(error) {
  statusText.textContent = messages[error.message] || "這次同步未能完成，請稍後再試。";
}

function showList(label, items) {
  if (!items.length) return;
  const heading = document.createElement("h3");
  heading.textContent = label + "（" + items.length + "）";
  const list = document.createElement("ul");
  for (const text of items) {
    const item = document.createElement("li");
    item.textContent = text;
    list.append(item);
  }
  results.append(heading, list);
}

function pageChangeLabel(page) {
  const oldLocation = page.fromParent || page.fromGroup;
  const newLocation = page.toParent || page.toGroup;
  if (page.placementChanged) return page.title + "（原屬 " + oldLocation + "，移至 " + newLocation + "）";
  if (page.kind === "added" && newLocation) return page.title + "（" + newLocation + "）";
  if (page.kind === "unclassified" && page.sourceHeading) return page.title + "（" + page.sourceHeading + "）";
  return page.title;
}

function showPreview(preview) {
  const first = preview.first ? "首次同步會建立之後的比對基準。引文比對有疑問的頁面會標為待複核。" : "";
  const updates = preview.changes.length - preview.unclassified;
  const links = preview.linkChanges ?? { added: [], removed: [] };
  const linkCount = links.added.length + links.removed.length;
  statusText.textContent = [first, updates ? "找到 " + updates + " 頁可匯入的變更。" : "沒有可匯入的頁面變更。",
    linkCount ? linkCount + " 條 Notion 原文連結有變更。" : "",
    preview.unclassified ? preview.unclassified + " 頁需先確認章節歸屬。" : "",
    "考題區不在同步範圍。"].filter(Boolean).join(" ");
  for (const [kind, label] of Object.entries(labels)) {
    const pages = preview.changes.filter(item => item.kind === kind);
    showList(label, pages.map(pageChangeLabel));
  }
  const linkLabel = ({ fromTitle, toTitle }) => fromTitle + " 連到 " + toTitle;
  showList("新增原文連結", links.added.map(linkLabel));
  showList("移除原文連結", links.removed.map(linkLabel));
  showList("待複核的地圖關聯", (preview.reviewRelations ?? []).map(relation =>
    relation.label + "（" + relation.fromTitle + "／" + relation.toTitle + "）"));
  applyButton.hidden = !updates && !linkCount && !preview.first;
  applyButton.textContent = updates || linkCount ? "確認匯入" : "建立比對基準";
  retryButton.hidden = false;
}

async function check(resume = false) {
  controller?.abort();
  controller = new AbortController();
  if (!resume) previewId = null;
  applyButton.hidden = true;
  retryButton.hidden = true;
  results.replaceChildren();
  statusText.textContent = "正在檢查兩科筆記…";
  try {
    for (;;) {
      const preview = await request("/api/notion/check", previewId ? { id: previewId } : {});
      previewId = preview.id;
      if (preview.stage === "review") {
        showPreview(preview);
        return;
      }
      statusText.textContent = "已檢查 " + preview.checked + " 頁，正在讀取其餘筆記…";
    }
  } catch (error) {
    if (error.name === "AbortError") return;
    if (error.message === "preview-expired") previewId = null;
    showError(error);
    retryButton.textContent = previewId ? "繼續檢查" : "再次檢查";
    retryButton.hidden = false;
  }
}

openButton.addEventListener("click", () => {
  dialog.showModal();
  check();
});
retryButton.addEventListener("click", () => check(retryButton.textContent === "繼續檢查"));
closeButton.addEventListener("click", () => dialog.close());
dialog.addEventListener("cancel", event => { if (applying) event.preventDefault(); });
dialog.addEventListener("close", () => {
  controller?.abort();
  if (imported) location.reload();
});

applyButton.addEventListener("click", async () => {
  applying = true;
  applyButton.disabled = true;
  closeButton.disabled = true;
  retryButton.hidden = true;
  statusText.textContent = "正在匯入已確認的變更…";
  try {
    const outcome = await request("/api/notion/apply", { id: previewId });
    imported = true;
    applyButton.hidden = true;
    results.replaceChildren();
    const changes = [outcome.count ? outcome.count + " 頁筆記" : "",
      outcome.linksChanged ? outcome.linksChanged + " 條原文連結變更" : ""].filter(Boolean);
    statusText.textContent = changes.length ? "已同步 " + changes.join("、") + "。回到地圖即可查看更新。"
      : "已建立兩科筆記的比對基準。";
    closeButton.textContent = "回到地圖";
  } catch (error) {
    showError(error);
    if (error.message === "preview-expired") {
      previewId = null;
      applyButton.hidden = true;
      retryButton.textContent = "再次檢查";
      retryButton.hidden = false;
    }
  } finally {
    applying = false;
    applyButton.disabled = false;
    closeButton.disabled = false;
  }
});
