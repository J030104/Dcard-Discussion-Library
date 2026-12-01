# 爬聞 Crawwl

先讀 `README.md` 和 `docs/收集與上架流程.md`。用繁體中文整理。自己的閱讀庫從空資料開始；demo/是隔離的公開導讀示範，禁止將其當成完整來源快照。第一次使用時執行 `python3 tools/workspace.py index`。

- 只想問問題時，先查現有資料並回答。要跨篇彙整時，依標題、看板、主題或文章 ID 查找，點回原文與樓層確認，再列共識、分歧及仍缺的證據。
- 收到要入庫的連結時，以文章 ID 查找既有紀錄。先讀 `article.json` 和 `STATE.md`，沿用同一份文章資料。
- 以瀏覽器依序閱讀可見內容，維持一致排序，分批保存並記錄展開的回覆、來源和時間。遇到驗證、存取限制或限流即保存進度並停止。About 預設選填，使用者指定時再收集。
- 每次重收另存快照。保留刪除或無法讀取的樓層位置，未知內容維持未知。把原文、使用者觀點、分析和外部查證分開保存，分析附可回查的來源。避免以按讚或少數留言推論整體。
- 每篇以 `STATE.md` 交接。結束時記錄實際完成的範圍、待辦與成果路徑。修改清單後執行 `python3 tools/workspace.py index`、`python3 tools/workspace.py check` 和 `python3 tools/reader.py check`。
- 閱讀資料和草稿預設留在本機。只有使用者指定目的地與分享範圍時才處理線上部署。
- 要求與既有授權清楚時直接完成，不重問已授權事項。對任務範圍、是否入庫、交付方式或規則適用有實質疑義時，主動提出具體問題，說明目前判斷與已完成／待確認事項；可在工作中詢問並繼續獨立工作，或先完成可逆調查、本機整理後在本輪交付時詢問。不能自行縮成只回覆聊天後無聲結案，也不把未回覆當成同意。
- 結束時分別說明來源保存、本機閱讀庫及使用者有指定的線上部署狀態，附成果入口、限制及下一步；待確認問題留在 STATE 或主題筆記。檢查通過或協作紀錄更新不等於入庫或部署完成。
- 工作流或方法學有變更時，依 `docs/工作流檢視.md` 重跑從收集、續跑與分析到閱讀及交付的檢查，完成後才更新可複用的 GitHub 範本內容。

## 搜尋主題、分析及選擇部署
- 使用者給關鍵字／主題時，透過可用且獲授權的瀏覽器／搜尋能力找候選，記於topics/notes/<主題ID>-research.md；分別標記實讀、未讀、取樣與來源限制，不把候選網址當成已讀內容。按文章ID接續。
- 問題導向取樣可直接做有來源的分析；scope寫清楚，不聲稱完整收集，不為了展示而補造原文。
- 跨篇整理使用templates/essence.json，把依據連到文章ID／樓層；沒有本機全文時用外部來源URL，不虛構庫內文章。workspace.py index產生精華閱讀資料。
- 預設本機保存。使用者選擇Sites或其他分享時，再按docs/DEPLOYMENT.md清理封裝、核對來源再散布權及觀眾；不得直接上傳整個工作區或複製他人的hosting識別。
- demo/、docs/screenshots/與核准品牌可進公開版本；私人discussions/、原始快照、About、工作筆記、catalog/history/、web/data/、Sites身分與憑證不得進Git。

## 首次設定

1. 確認目前工作目錄是使用者開啟的專案副本，內有 `tools/workspace.py`、`index.html` 及 `demo/index.html`。先讀 README 與收集流程；若已有 `discussions/*/article.json`，沿用現有資料，不能重新初始化或清空。demo 不匯入私人收藏。
2. 確認 Python 3.10+：執行 `python3 --version`；Windows 可用 `py -3 --version`，並在下列指令把 `python3` 換成 `py -3`。核心閱讀與管理工具只用標準函式庫；若出現 `ZoneInfoNotFoundError`，在使用者選定的 Python 環境安裝 `tzdata`（Windows：`py -3 -m pip install tzdata`），再重跑原指令。不要宣稱替使用者安裝了尚未安裝的環境。
3. 在專案根目錄依序執行：

   ```sh
   python3 tools/workspace.py index
   python3 tools/workspace.py check
   python3 tools/reader.py check
   python3 tools/serve_reader.py
   ```

   前三項成功後，讓最後一項留在持續執行的終端／工作階段；服務只綁定 `127.0.0.1`。預設埠被占用時，保留原服務，改用 `python3 tools/serve_reader.py --port 8766`，交付時使用實際埠號。
4. 驗證首頁 `http://127.0.0.1:8765/` 與示範 `http://127.0.0.1:8765/demo/` 能開啟。新副本的首頁應為 0 篇；既有副本保留原篇數。確認示範能切到「論點分析」並以 B1 導讀回查；精華入口預設收合。若沒有瀏覽器能力，至少檢查 HTTP 回應，明記未做畫面驗收，請使用者自行開啟。索引建立後，也可直接開 `index.html` 或 `demo/index.html` 離線閱讀；編輯分類需要服務。
5. 回覆實際使用的 Python 版本、檢查結果、可點擊的首頁與示範網址，以及如何關閉服務（Ctrl+C）。明確說明資料留在本機、尚未部署；接著可接收來源連結或主題關鍵字。瀏覽器／搜尋權限不足時不要虛構來源。若助手無法維持常駐服務，交付啟動命令及離線入口，不聲稱網址持續可用。

首次設定不需 Node.js。修改程式時的完整驗收另需 Node.js 20+，執行 `python3 tools/review_workflow.py --template-only`；已有私人資料的副本用不帶 `--template-only` 的完整檢查。選擇靜態輸出或 Sites 時才依 `docs/DEPLOYMENT.md` 處理權利、觀眾及封裝，不自動提交、推送或部署私人收藏。
