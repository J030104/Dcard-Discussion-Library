# 本機閱讀與選擇分享

## 先留在本機

```sh
python3 tools/workspace.py index
python3 tools/serve_reader.py
```

開啟 `http://127.0.0.1:8765`；服務只綁定本機。關閉終端程式即停止。本機編輯分類會存回自己的工作區。索引建立後也可直接開 `index.html` 離線閱讀；`demo/index.html` 可獨立離線開啟。

## 使用自己的 Sites 或靜態主機

請先對 AI 指定要分享哪些內容、目的地及觀眾。原文能公開讀取，不代表可以將全文或留言再散布；依已取得的權利及分享範圍挑選內容。沒有授權時可像 demo/ 一樣只分享有限短引文、來源與原創轉述分析。

需要封裝自己的已上架閱讀內容時，可選擇使用 Node.js 18 以上：

```sh
node tools/prepare_reader_export.mjs
```

輸出位於 `public-reader-export/dist/`，只包含 reader.published 文章、分析及展示媒體。原始擷取、STATE、額外 About、工作筆記及 hosting／帳號識別不會隨附。**公開封裝仍可能包含已上架的完整原文；檔案範圍清理不能替代權利與觀眾確認。** 請檢視輸出後才交給主機，勿上傳整個工作區。

若使用 Sites，請讓已連接的 AI 按當時的 Sites skill 建立或重用**你自己的** project，使用輸出的 dist 作靜態目錄，保留所選觀眾並等部署成功後驗證入口。空白範本不綁定任何 Sites 帳號、網址、憑證或專案識別；也可使用其他靜態主機。

## 已授權專案的發布完成檢查

一旦擁有者已記錄自己的固定目的地、觀眾與持續發布授權，同範圍更新直接接續發布，不每次重問。開始時先確認來源庫與目的地可用；Sites來源命令應從其隔離來源副本或空目錄執行，不能在私人收藏根目錄初始化 Git。

封裝清理、index／reader檢查、Git來源推送與儲存版本都不等於上線。對即將部署的確定輸出，先計算雜湊：

```sh
python3 tools/check_publication.py --bundle public-reader-export/dist --fingerprint-only
```

這只證明本機內容，輸出不代表發布。原生主機回報部署 `succeeded` 後，保存 `type: publish`、`project_id`、`id`或`deployment_id`、`version_id`、`url`，並附上本次完整 `source_commit_sha` 與先前計算的 `bundle_sha256`。自行保存的回執路徑不應提交到公開範本。再核對相同封裝：

```sh
python3 tools/check_publication.py --bundle public-reader-export/dist --receipt /path/to/your/deployment-receipt.json --project-id YOUR_PROJECT_ID
```

此工具只做本機封裝與回執的一致性檢查，不能產生或取代主機成功回執，也不能替代另外要求的訪客驗證。它會拒絕舊版成功、缺雜湊、不同內容、不同網站及尚未部署的狀態。確認本次成功與入口後，才以網站網址作主要交付；獨立HTML只作補充。

## 連線或預覽受阻

先依實際錯誤區分工作目錄、來源分支、認證、DNS／網路、服務與預覽限制。DNS失敗可用本輪已授權、確實需要的另一服務做一次對照；若整個執行環境均不能連線，不宣稱已證實單一服務故障。檢查是否有適用的受支援連接工具，但不要假設能寫GitHub就能寫另一個主機的來源庫。禁止改IP、關閉限制或用未授權通道繞過。

預覽受限不自動取消已授權部署。只有必要能力確實不可用且沒有安全支援路徑時，才回報「未完成」，列明已完成、實際錯誤、已排查項及接續點；不把本機HTML當作完整發布，也不建立重試排程。
