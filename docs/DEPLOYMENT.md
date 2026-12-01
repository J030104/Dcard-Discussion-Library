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
