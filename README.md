<div align="center">
  <img src="web/assets/crawwl-logo.svg" width="300" alt="爬聞 Crawwl">
  <h1>先看重點，再回到值得細讀的討論。</h1>
  <p>私人保存 · 有來源的論點分析 · 跨篇主題整理</p>
  <p><a href="#先看實際示範">看介面</a> · <a href="#開始使用">開始使用</a> · <a href="docs/收集與上架流程.md">給 AI 的工作流</a></p>
</div>

想知道一串留言的共識與分歧，卻不想每次從頭翻。**爬聞 Crawwl** 把文章、樓層與有來源的分析整理成可以回訪的閱讀庫：先讀整理，想深入時再回原文核對。

AI 助手負責搜尋、閱讀與分析；爬聞提供可接續的檔案結構、核對工具與閱讀介面。你的收藏預設留在自己的電腦，使用熟悉的 AI／Codex 即可開始。

## 先看實際示範

同一篇公開烹飪提問，從「底部焦黃，上層卻還沒熟？」看整理如何把**共同建議、額外分支和未知條件**分開。

| 先看有來源的整理 | 想深入，再回到討論 |
| --- | --- |
| [![實際論點分析畫面](docs/screenshots/analysis.jpg)](docs/screenshots/analysis.jpg) | [![實際討論導讀畫面](docs/screenshots/reader.jpg)](docs/screenshots/reader.jpg) |
| 兩則建議都談燜煮；選粉只是其中一則的分支。原作者說會試，不能當成已成功。 | 保留必要短引文與原創轉述，點 B1、B1-1、B2 可回原樓層，而不必公開重刊整串。 |

這是 **2026-12-01 UTC 當次觀察的 3 個留言位置**，不是完整抓取、即時資料或烹調實驗。其餘側欄篇名和數字已標明虛構示範。示範不含完整正文、完整留言、作者識別或原圖。[來源與範圍](docs/DEMO_SOURCE.md)。

[開啟本機示範](demo/index.html)（下載完整資料夾後直接開啟），或啟動下方服務到 `/demo/`。GitHub 的檔案預覽不會執行互動頁面。

## 三種日常用法

| 對 AI 說 | 你會留下什麼 |
| --- | --- |
| **「把這篇允許收集的公開討論保存起來，下次從同一篇接續。」** | 按文章 ID 管理的來源、閱讀資料與 `STATE.md`。有範圍、有時間，限制與未讀內容也保留。 |
| **「幫我看這串的共識、分歧與證據；附樓層，我想自己核對。」** | 單篇論點分析與可回查來源，分清原作者描述、留言建議、AI 推論與仍未知的事。 |
| **「找幾篇聊這個關鍵字的討論，整理共同點和不同條件。」** | 候選與實讀紀錄，以及連到各篇／樓層的跨篇精華；來源不足就留下缺口。 |

搜尋來源由有瀏覽器／搜尋權限的 AI 助手進行，網頁搜尋欄用於庫內內容。這套工具不提供背景爬蟲；遇到限流、驗證或存取拒絕就保存進度停止。公開可讀也不等於可任意再散布全文。

## 開始使用

需要 **Python 3.10+** 與一般瀏覽器。示範本身可離線閱讀，沒有外部套件或模型服務依賴。

1. 使用 **Use this template** 建立自己的副本，或下載目前分支的 ZIP。要存私人收藏，請使用自己的私人儲存庫。
2. 在資料夾開啟終端，執行：

   ```sh
   python3 tools/workspace.py index
   python3 tools/serve_reader.py
   ```

3. 到 [http://127.0.0.1:8765/demo/](http://127.0.0.1:8765/demo/) 試用導讀與分析；首頁 `/` 是你自己的空白閱讀庫。
4. 在同一資料夾開啟 AI／Codex 專案，請助手先讀 `AGENTS.md`，再貼來源連結或主題關鍵字。

Windows 可將 `python3` 換成 `py -3`；若缺時區資料，執行 `py -3 -m pip install tzdata`。索引建立後可直接用瀏覽器開 `index.html`，編輯本機分類才需要服務。

<details>
<summary>用 Git 試看目前預覽分支</summary>

```sh
git clone --branch crawwl/public-reader-demo https://github.com/J030104/dcard-discussion-library.git
cd dcard-discussion-library
python3 tools/workspace.py index
python3 tools/serve_reader.py
```

</details>

### 決定資料留在哪裡

預設本機保存；原文與工作筆記由 `.gitignore` 隔開。若選擇 Sites 或其他靜態主機，使用自己的帳號及專案，先指定觀眾並檢視隔離輸出，勿直接上傳整個資料夾。[本機與選擇部署](docs/DEPLOYMENT.md)。

[完整收集與分析流程](docs/收集與上架流程.md) · [跨篇精華格式](templates/essence.json) · [公開範本驗收](docs/工作流檢視.md)
