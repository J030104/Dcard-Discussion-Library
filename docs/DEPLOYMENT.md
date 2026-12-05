# 本機閱讀與選擇分享

## 本機使用

```sh
python3 tools/workspace.py index
python3 tools/serve_reader.py
```

開啟 `http://127.0.0.1:8765`；只綁本機，關閉程式即停止。分類編輯存回自己的工作區。索引建好後，也可離線開 `index.html` 或 `demo/index.html`。

## 選定目的地與輸出

首次分享時指定內容、目的地及觀眾；已有自己的固定目的地、觀眾與持續發布授權時直接沿用，不每次重問。公開可讀不等於取得全文再散布權，依既有權利及範圍選內容；未有全文授權可使用有限短引文、來源與原創分析。

有待發布內容時先預檢一次來源與目的地；同輪沿用結果，變更或報錯才重查。未設定目的地的副本仍預設本機。用Node.js 18+建立隔離輸出：

```sh
node tools/prepare_reader_export.mjs
```

`public-reader-export/dist/`只帶 `reader.published`閱讀資料、分析及展示媒體，可能含完整原文；不含原始擷取、STATE、額外About、工作筆記或hosting識別。檔案清理不代替既有分享授權，勿上傳整個工作區。

## Sites

按當時 Sites skill 建立或重用自己的project與原觀眾；來源工具從隔離來源副本或空目錄開始，不在私人收藏根目錄初始化Git。按技能完成來源commit／push、封裝、儲存版本與部署，憑證只在工具指定的記憶體／stdin使用。

對確定輸出計算本輪雜湊，再保存原生部署成功回執及對應來源commit：

```sh
python3 tools/check_publication.py --bundle public-reader-export/dist --fingerprint-only
python3 tools/check_publication.py --bundle public-reader-export/dist --receipt /path/to/your/deployment-receipt.json --project-id YOUR_PROJECT_ID
```

回執需原生 `type: publish`、project／deployment／version、成功狀態及網址，另附本次完整 `source_commit_sha` 與 `bundle_sha256`。回執與帳號資料不提交公開範本。這個工具核對一致性，不會替主機產生成功證據；實際封裝路徑依Sites工具回傳結果替換。

## 其他靜態主機

可使用其他主機。採該主機本次成功回執及內容／版本對應證據，驗證實際網址；不要求填造Sites的project_id、version_id等欄位，也不強套Sites專用 `check_publication.py`。

## 驗收與受阻

本機檢查、Git推送與儲存版本都不等於上線。部署處理中沿原ID查至終態；已回本次成功與網址就不重查。抽查本輪入口及重要來源；分享範圍或封裝方式改變時加未登入及私人檔案未暴露檢查。

連線失敗按實際錯誤查目錄、分支、認證、網路或服務，正式權限申請可用就申請；未確認某設定存在前不要求使用者找開關，不繞過拒絕。預檢受阻仍可完成本機獨立工作；預覽受限只記該驗證限制，不自動取消其餘已授權部署。

回覆實際網站入口；確實受阻時說明本機／線上狀態、錯誤與接續點。保留最後成功紀錄，不以HTML或舊版本假裝本次發布，不建立重試排程。
