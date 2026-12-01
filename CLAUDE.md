# 圖書資訊學 × 技術服務｜概念地圖

這是 Jill 的國考學習網站。使用者先從地圖看主題架構與跨科關聯，再打開筆記和 Notion 原文。以複習時找得到、看得懂、能回查為整理原則。

## 分工

- Notion 代理人提供異動清單，包含頁名、原文連結、異動時間、變更重點與待確認事項。
- Claude Code 核對原文與現有地圖，判斷應補入既有主題、建立子題或新增跨科關聯，再修改 GitHub 原始碼。
- Jill 審閱修改後決定是否合併與部署。正式網站由私有 ChatGPT Sites 託管。

## 原始碼與建置

- `content/` 是主題、筆記、關聯及 Notion 連結的來源。先修改來源，再以 `node build.mjs` 產生 `dist/data.json`。
- `dist/` 的 HTML、CSS 和前端 JavaScript 是直接維護的介面。保留概念地圖、閱讀面板與 Notion 原文連結的操作。
- `worker/` 負責網站執行與 Notion 同步。現有同步分成「檢查更新」和「確認匯入」，保留兩步流程。
- 驗證時依序執行 `node build.mjs` 和 `node build-worker.mjs`。保留 `.openai/hosting.json` 的網站設定，避免將憑證提交到 GitHub。
- GitHub Pages 是公開的靜態版本。`main` 合併後由 `.github/workflows/pages.yml` 執行 `node build-pages.mjs` 並發布 `_site/`。這個版本沒有 worker，因此隱藏 Notion 同步按鈕，內容以 `content/` 為準。網站位於 `/lis-study-map/` 子路徑，`dist/` 的資源須使用相對路徑。

## 筆記異動的處理方式

1. 從最新的 `main` 開工作分支。閱讀 Notion 異動清單、原文與相關的地圖節點。無法存取原文時，指出缺少的頁面，請 Jill 提供摘錄或存取權。
2. 對照地圖現有架構，先提出異動對應與理由。保留「圖書館名稱的沿革」與「圖書館學科的發展」各自的脈絡。改名或移動主題時，同步核對原文連結與跨科關聯。
3. 完成核准範圍內的修改與建置驗證，回報資料放在哪裡、相關連結如何調整、驗證結果與待確認事項。交給 Jill 審閱後再合併；GitHub 合併後，正式 Sites 需另外部署。
