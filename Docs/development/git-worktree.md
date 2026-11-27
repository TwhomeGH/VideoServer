# Git worktree：同一個 repo，多個工作目錄

`git worktree` 讓同一個 Git repository 同時有多個工作目錄。每個目錄可以有不同分支或 commit，
但它們共用同一份 `.git` 物件庫與歷史，不需要像 `git clone` 一樣複製整個 repo。

## 與 clone 的差別

| | `git clone` | `git worktree` |
| --- | --- | --- |
| 物件庫 | 另一份 | 共用原本的 `.git` |
| 歷史同步 | 要 fetch／push | 共用，兩邊看到同一批 commit |
| 適合 | 獨立倉庫、完全不同 remote | 同一專案的多分支／舊 commit |
| 磁碟 | 較大 | 較小，但 `node_modules` 等仍需各自安裝 |

## 常用指令

```sh
# 看目前有哪些 worktree
git worktree list

# 從既有分支或 commit 開一個新目錄
git worktree add ../my-project-old <commit>

# 同時建立新分支（推薦要修改時使用）
git worktree add -b tutorial/01-copy-id ../my-project-old 3b9e35b^

# 分離 HEAD，只讀或暫時實驗（不要直接在 detached HEAD 上長期開發）
git worktree add --detach ../my-project-old c2a03ad

# 清理 worktree：不要直接 remove；先看下方「清理：回收站優先」
# git worktree remove 是直接刪除，不進回收站

# 手動刪除目錄後，清掉 Git 的中繼資料
git worktree prune
```

## 這個專案的使用情境

- 從舊 commit 重做 tutorial，不影響目前工作區。
- 一邊保留 feature 改動，一邊開另一份 main 重現 bug。
- 比較兩個版本的 UI／API，不必一直 stash／checkout。
- 在獨立目錄跑舊版測試，避免污染目前 `local/development` 或 Docker volume。

範例：練習 Level 1。

```powershell
git worktree add -b tutorial/01-copy-id ..\VideoServer-tutorial-01 3b9e35b^
cd ..\VideoServer-tutorial-01
npm --prefix web/admin ci
$env:DVN_ADMIN_PASSWORD = 'tutorial-password-123'
npm run dev
```

Linux／macOS：

```sh
git worktree add -b tutorial/01-copy-id ../VideoServer-tutorial-01 3b9e35b^
cd ../VideoServer-tutorial-01
npm --prefix web/admin ci
DVN_ADMIN_PASSWORD=tutorial-password-123 npm run dev
```

## 注意事項

- **同一個分支不能同時 checkout 在兩個 worktree**；要修改就建新分支，或使用 detached HEAD。
- 每個 worktree 有各自的未提交變更、`node_modules`、建置產物與 `local/development`；不是共用工作檔。
- 不要把 worktree 建在 repository 內部；放在隔壁目錄最容易管理，也避免被掃描或提交。
- 兩個 worktree 同時跑 `npm run dev` 會搶 5173／18610 等端口；一次只啟動一組，或改端口。
- Docker Compose 的 project name、volume 與 ports 也可能衝突；不要在兩份目錄同時起同一組 testing stack。
- 手動刪掉 worktree 目錄不會自動清 Git 中繼資料，要跑 `git worktree prune`。
- worktree 內的 commit 仍在同一個 repo；完成後可用一般 `git push`，不要以為它是另一個 clone。

## 清理：回收站優先

**預設把整個 worktree 目錄送系統回收站，再清 Git metadata。** `git worktree remove` 是直接刪除，不進回收站，沒有 undo。

此 repo 提供 Node helper（使用既有 `trash` 依賴，跨 Windows／macOS／Linux）；第一次使用先在專案根目錄執行 `npm ci`。

```powershell
# 預覽
npm run worktree:cleanup -- --path ../VideoServer-tutorial-01 --dry-run

# 實際送回收站
npm run worktree:cleanup -- --path ../VideoServer-tutorial-01
```

有未提交變更但確定不要時：

```powershell
npm run worktree:cleanup -- --path ../VideoServer-tutorial-01 --discard-changes
```

`--discard-changes` 仍送回收站，不是永久刪除。helper 會拒絕主 worktree、列出變更、確認已註冊，並在回收後執行 `git worktree prune`；分支不會自動刪除。若需要保留「從回收站還原後仍能被 Git 認得」的能力，先不要用 helper 自動 prune，改用下方手動流程並暫緩 prune。

### 清理前

```powershell
# 回到主 repo，不是 tutorial worktree
cd <你的 VideoServer 專案路徑>

git worktree list
git -C ../VideoServer-tutorial-01 status --short
git -C ../VideoServer-tutorial-01 log --oneline main..HEAD
```

先停止會占用檔案的程式：`npm run dev`、Vite、Docker Compose、VS Code 檔案監看。

### 建議流程

1. 確認沒有要保留的未提交內容；必要時先 commit 或 `git diff > patch`。
2. 優先用 helper；若 helper 不可用，再用系統回收站移動整個 worktree 目錄：
   - Windows：檔案總管一般 Delete；不要 Shift+Delete。
   - macOS：Finder「移到垃圾桶」。
   - Linux：`gio trash ../VideoServer-tutorial-01` 或桌面垃圾桶。
3. 目錄消失後清 metadata：

```powershell
git worktree prune
git worktree list
```

4. 分支不會自動刪除。確認已合併後才刪：

```powershell
git branch -d tutorial/01-copy-id
```

未合併但確定不要時才用 `git branch -D`；先確認 `git log main..tutorial/01-copy-id` 與 `git reflog`。

### 什麼可以送回收站、什麼可直接清

| 目標 | 處理 |
| --- | --- |
| 整個 worktree 目錄 | **回收站** |
| source、未提交、untracked 變更 | **回收站** |
| 用途不確定的日誌／暫存檔 | **回收站** |
| `web/admin/node_modules/`、建置產物 | 可直接清，可重建 |
| `local/development` 內的執行時資料 | 先確認內容；不確定就回收 |
| Git 分支 | 不是檔案；合併後才 `git branch -d` |

不要把整個 worktree 當成「可重建產物」直接 `rm -rf`。

### `git worktree prune` 會切斷 Git 連結

`git worktree prune` 不是刪檔案，也不是刪分支；它移除的是 `.git/worktrees/<name>` 這個**指向已不存在目錄**的 Git 管理記錄。

```powershell
git worktree list          # 可能顯示 prunable
git worktree prune -n -v   # 只預覽，不移除
git worktree prune -v      # 真正移除 stale metadata
```

| 情況 | 正確處理 |
| --- | --- |
| worktree 被移到新路徑，目錄還在 | 用 `git worktree repair` 修正路徑；**不要 prune** |
| worktree 目錄已刪除／已送回收站 | 確認不再需要 Git worktree 還原後，再 prune |

> **回收站保留的是檔案；prune 會讓 Git 不再認得那個 worktree。** 已 prune 後再從回收站還原到同一路徑，`git status` 會顯示 `not a git repository`；即使跑 `git worktree repair` 也無法重建已移除的管理記錄。此時只能重新 `git worktree add`，或把還原的檔案當一般檔案搬回。若還想保留直接繼續使用同一個 worktree 的能力，先不要 prune。

### 移動 worktree：用 `repair`，不要 `prune`

目錄還在、只是換路徑時：

```powershell
# 在主 repo 執行；參數是 worktree 的新路徑
git worktree repair ../VideoServer-tutorial-01-new

git worktree list
git -C ../VideoServer-tutorial-01-new status --short
```

`repair` 可能印出 `gitdir incorrect`，但 exit code 0 代表已修正；用 `git worktree list` 與 `status` 驗證。

### `git worktree remove` 的行為

| 行為 | 注意 |
| --- | --- |
| 直接刪除 | **不進回收站，沒有 undo** |
| dirty worktree | 有 modified／untracked 時拒絕 |
| `--force` | 連未提交內容一起刪，不可回收 |
| 分支 | 不會刪除，需另外處理 |
| 目錄已不存在 | 用 `git worktree prune` 清 metadata |

只有「內容已確認不需要、也不需要可還原」時才用 `git worktree remove --force`；教學與日常開發請走回收站流程。

### 剛 checkout 也可能顯示 modified

Windows 的 CRLF／BOM 可能讓新 worktree 出現只差行尾的 modified。先確認：

```powershell
git -C ../VideoServer-tutorial-01 diff --ignore-space-at-eol --stat
git -C ../VideoServer-tutorial-01 diff --numstat
```

不要因為看到 `M` 就直接 `--force`。

## 查證來源

教程只給最短操作路徑；行為有疑問時查 Git 本身：

```powershell
git worktree -h
git help worktree
git worktree repair -h
```

官方文件：[git-worktree](https://git-scm.com/docs/git-worktree)。

Git for Windows 的本機 HTML 文件通常在 `%ProgramFiles%\Git\mingw64\share\doc\git-doc\git-worktree.html`；請用 `$env:ProgramFiles` 取得實際路徑。Linux／macOS 可用 `man git-worktree`。

**不要用 `git reset --hard` 清掉目前工作區**；worktree 的目的就是避免這種操作。
