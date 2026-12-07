// lib.mjs — finished-work の純粋な関数（ファイル・git・gh・OS には触れない）。
// list-finished.mjs と remove-finished.mjs が集めた材料をここで判定する。test/finished-work.test.mjs が直接 import する。

/** 候補にする区分。active と unknown は候補にしない（unknown は表に出すだけ）。 */
export const CANDIDATE_CATEGORIES = ["merged", "stale-detached"];

/** linked worktree でも候補にしないブランチ。 */
export const PROTECTED_BRANCHES = ["main", "master", "develop", "production"];

/**
 * 未コミットの数から外すファイル。Claude Code が許可を足すたびに書き換えるだけで、作業の中身ではない。
 * Workflow が作る .claude/worktrees/wf_* は、ほぼ全部これだけが変わっている。
 */
export const IGNORABLE_PATHS = [".claude/settings.local.json"];

const DAY_MS = 24 * 60 * 60 * 1000;

/** 区切りを / にそろえ、末尾の / を落とす。 */
export function toSlash(p) {
  const s = String(p).replace(/\\/g, "/");
  return /^[A-Za-z]:\/$/.test(s) || s === "/" ? s : s.replace(/\/+$/, "");
}

/** 比較用のキー。Windows では大文字小文字を区別しない。 */
export function pathKey(p, caseInsensitive = process.platform === "win32") {
  const s = toSlash(p);
  return caseInsensitive ? s.toLowerCase() : s;
}

/** child が parent と同じか、その下にあるか。 */
export function isUnder(child, parent, caseInsensitive) {
  const c = pathKey(child, caseInsensitive);
  const p = pathKey(parent, caseInsensitive);
  return c === p || c.startsWith(p.endsWith("/") ? p : p + "/");
}

/**
 * `git worktree list --porcelain` を読む。先頭の項目が本体の作業コピー（isMain: true）。
 * 返す項目: { path, head, branch, detached, bare, locked, prunable, isMain }
 */
export function parseWorktreePorcelain(text) {
  const out = [];
  let cur = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (line.startsWith("worktree ")) {
      cur = { path: toSlash(line.slice(9)), head: null, branch: null, detached: false, bare: false, locked: false, prunable: false, isMain: out.length === 0 };
      out.push(cur);
      continue;
    }
    if (!cur || line === "") continue;
    if (line.startsWith("HEAD ")) cur.head = line.slice(5);
    else if (line.startsWith("branch ")) cur.branch = line.slice(7).replace(/^refs\/heads\//, "");
    else if (line === "detached") cur.detached = true;
    else if (line === "bare") cur.bare = true;
    else if (line === "locked" || line.startsWith("locked ")) cur.locked = true;
    else if (line === "prunable" || line.startsWith("prunable ")) cur.prunable = true;
  }
  return out;
}

/**
 * `git status --porcelain` を数える。
 * dirty: 追跡中のファイルの変更 / untracked: 未追跡 / ignored: IGNORABLE_PATHS だけの変更（dirty に数えない）
 */
export function parseStatus(text, ignorable = IGNORABLE_PATHS) {
  const r = { dirty: 0, untracked: 0, ignored: 0 };
  for (const line of String(text).split(/\r?\n/)) {
    if (line.length < 4) continue;
    const xy = line.slice(0, 2);
    let path = line.slice(3);
    if (path.includes(" -> ")) path = path.split(" -> ").pop();
    path = path.replace(/^"(.*)"$/, "$1");
    if (xy === "??") r.untracked += 1;
    else if (ignorable.includes(path)) r.ignored += 1;
    else r.dirty += 1;
  }
  return r;
}

/**
 * 同じブランチ名の PR から 1 つを選ぶ（gh pr list --head <branch> --json number,state,mergedAt,headRefOid,isCrossRepository,url）。
 * 開いた PR があれば open、なければ最後にマージされたもの、なければ閉じたもの、なければ none。
 */
export function pickPr(prs) {
  const own = (prs || []).filter((p) => !p.isCrossRepository);
  const open = own.find((p) => p.state === "OPEN");
  if (open) return { state: "open", number: open.number, url: open.url ?? null };
  const merged = own.filter((p) => p.state === "MERGED").sort((a, b) => String(b.mergedAt).localeCompare(String(a.mergedAt)))[0];
  if (merged) return { state: "merged", number: merged.number, mergedAt: merged.mergedAt, headRefOid: merged.headRefOid ?? null, url: merged.url ?? null };
  const closed = own.find((p) => p.state === "CLOSED");
  if (closed) return { state: "closed", number: closed.number, url: closed.url ?? null };
  return { state: "none" };
}

/** ISO 日時の YYYY-MM-DD 部分（ローカル時刻）。無ければ "-"。 */
export function day(iso) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * worktree 1 つの区分を決める。
 * w: { isMain, isMainClone, bare, prunable, detached, branch, dirty, untracked, lastCommitAt, pr }
 *   isMainClone: このパスがどれかのリポジトリの本体の作業コピーでもある（念のための二重の柵）
 *   pr: pickPr の結果に headInPr（true / false / null）を足したもの。gh が失敗したら { state: "error", error }
 * 返す値: { category: "merged" | "stale-detached" | "active" | "unknown", reason }
 */
export function classify(w, { now = Date.now(), days = 7 } = {}) {
  if (w.isMain || w.isMainClone) return { category: "active", reason: "本体の作業コピーなので候補にしません" };
  if (w.bare) return { category: "active", reason: "bare リポジトリです" };
  if (w.prunable) return { category: "unknown", reason: "フォルダがありません。本体で git worktree prune を実行すると記録が消えます" };
  const changes = (w.dirty || 0) + (w.untracked || 0);
  if (w.detached || !w.branch) {
    if (changes > 0) return { category: "active", reason: `detached HEAD で、未コミット・未追跡が ${changes} 件あります` };
    const t = w.lastCommitAt ? new Date(w.lastCommitAt).getTime() : NaN;
    if (Number.isNaN(t)) return { category: "unknown", reason: "最終コミットの日時を読めません" };
    const age = Math.floor((now - t) / DAY_MS);
    if (now - t < days * DAY_MS) return { category: "active", reason: `detached HEAD で、最終コミットが ${days} 日以内です` };
    return { category: "stale-detached", reason: `detached HEAD で変更がなく、最終コミットから ${age} 日たっています` };
  }
  if (PROTECTED_BRANCHES.includes(w.branch)) return { category: "active", reason: `${w.branch} ブランチなので候補にしません` };
  const pr = w.pr || { state: "error", error: "PR を調べていません" };
  if (pr.state === "error") return { category: "unknown", reason: `PR を調べられません: ${pr.error}` };
  if (pr.state === "open") return { category: "active", reason: `PR #${pr.number} が開いています` };
  if (pr.state === "closed") return { category: "unknown", reason: `PR #${pr.number} はマージされずに閉じられています` };
  if (pr.state === "none") return { category: "active", reason: "PR がありません" };
  if (pr.headInPr === false) return { category: "unknown", reason: `PR #${pr.number} のマージ後に、PR にも main にもないコミットがあります` };
  if (pr.headInPr == null) return { category: "unknown", reason: `PR #${pr.number} はマージ済みですが、手元のコミットが PR に入っているかを確かめられません` };
  return { category: "merged", reason: `PR #${pr.number} が ${day(pr.mergedAt)} にマージ済みです` };
}

export function isCandidate(category) {
  return CANDIDATE_CATEGORIES.includes(category);
}

/**
 * remove-finished が 1 つのパスを消してよいかを決める。
 * target: 消したいパス / entries: そのリポジトリの parseWorktreePorcelain の結果 / mainPaths: 見つけた本体の作業コピー全部
 * status: parseStatus の結果 / sessions: そのパスを cwd に持つ claude のセッション
 * dotGit: そのパスの .git の形（"file" = linked worktree / "dir" = 本体 / "missing"）
 * row: list と同じ判定の結果（{ category, reason, head, headOnRef }）。無ければ判定できないものとして飛ばす。
 * allowActive: 区分が active / unknown でも消す（そのパスを --allow-active で名指ししたとき）
 * allowUnreachable: HEAD がどのブランチにも入っていなくても消す（そのパスを --allow-unreachable で名指ししたとき）
 * recent: recentActivity の結果（中のファイルが最近更新されたか）/ allowRecent: それでも消す（--allow-recent で名指ししたとき）
 * 返す値: { ok: true, action: "remove" | "prune", force, entry } または { ok: false, reason, entry? }
 */
export function planRemoval({ target, entries, mainPaths = [], status, sessions = [], dotGit, row, recent, includeDirty = false, stopSessions = false, allowActive = false, allowUnreachable = false, allowRecent = false }) {
  const list = entries || [];
  if (list.length === 0) return { ok: false, reason: "git の worktree 一覧を読めません" };
  const idx = list.findIndex((e) => pathKey(e.path) === pathKey(target));
  if (idx < 0) return { ok: false, reason: "このリポジトリの git worktree ではありません（worktree の一番上のフォルダを渡してください）" };
  const entry = list[idx];
  if (idx === 0 || entry.isMain) return { ok: false, reason: "本体の作業コピーなので消しません", entry };
  if (mainPaths.some((m) => pathKey(m) === pathKey(target))) return { ok: false, reason: "どれかのリポジトリの本体の作業コピーなので消しません", entry };
  if (mainPaths.some((m) => isUnder(m, target) && pathKey(m) !== pathKey(target))) return { ok: false, reason: "中に本体の作業コピーがあるので消しません", entry };
  if (entry.bare) return { ok: false, reason: "bare リポジトリです", entry };
  if (entry.locked) return { ok: false, reason: "ロックされています。git worktree unlock で外してから消してください", entry };
  if (entry.prunable) return { ok: true, action: "prune", force: false, entry };
  if (dotGit === "dir") return { ok: false, reason: "中の .git がフォルダです（本体の作業コピーの形）。消しません", entry };
  if (dotGit !== "file") return { ok: false, reason: "中に .git ファイルがありません。worktree の形を確かめられないので消しません", entry };
  if (!status) return { ok: false, reason: "git status を読めません", entry };
  if (!row) return { ok: false, reason: "区分を判定できません", entry };
  if (!isCandidate(row.category) && !allowActive) {
    return { ok: false, reason: `区分が ${row.category} です（${row.reason}）。消すには --allow-active <このパス> を付けてください`, entry };
  }
  if (row.headOnRef !== true && !allowUnreachable) {
    const sha = String(row.head || entry.head || "").slice(0, 8) || "?";
    const why = row.headOnRef === false ? `HEAD ${sha} はどのローカルブランチにも origin のブランチにも入っていません` : `HEAD ${sha} がどこかのブランチに入っているかを確かめられません`;
    return { ok: false, reason: `${why}。消すとこのコミットを取り戻しにくくなります。消すには --allow-unreachable <このパス> を付けてください`, entry };
  }
  const changes = status.dirty + status.untracked;
  if (changes > 0 && !includeDirty) {
    return { ok: false, reason: `未コミット ${status.dirty} 件・未追跡 ${status.untracked} 件があります（--include-dirty を付けると消します）`, entry };
  }
  if (sessions.length > 0 && !stopSessions) {
    const pids = sessions.map((s) => s.pid).join(", ");
    return { ok: false, reason: `Claude Code のセッション（PID ${pids}）がこのフォルダで開いています。Orca で閉じるか、--stop-sessions を付けてください`, entry };
  }
  if (!allowRecent) {
    if (!recent) return { ok: false, reason: "中のファイルの更新日時を確かめられません", entry };
    if (recent.active) return { ok: false, reason: `${recent.reason}。使用中とみなして飛ばします（無人ループが動いている可能性があります）。消すには --allow-recent <このパス> を付けてください`, entry };
  }
  return { ok: true, action: "remove", force: changes > 0 || status.ignored > 0, entry };
}

/** worktree を消したあとでローカルブランチを消してよいか。PR がマージ済みで、ほかの worktree が使っていないときだけ。 */
export function shouldDeleteBranch({ branch, pr, entries = [], removedPath, category }) {
  if (!branch) return { ok: false, reason: "ブランチがありません（detached HEAD）" };
  if (!isSafeBranchName(branch)) return { ok: false, reason: "ブランチ名が - で始まるので、git と gh に渡しません" };
  if (category !== "merged") return { ok: false, reason: `区分が ${category ?? "不明"} なので、ブランチは merged の行でだけ消します` };
  if (PROTECTED_BRANCHES.includes(branch)) return { ok: false, reason: `${branch} は消しません` };
  if (!pr || pr.state !== "merged") return { ok: false, reason: "PR がマージ済みではないので消しません" };
  const other = entries.find((e) => e.branch === branch && pathKey(e.path) !== pathKey(removedPath || ""));
  if (other) return { ok: false, reason: `ほかの worktree（${other.path}）が使っています` };
  return { ok: true };
}

// ---------------------------------------------------------------- Claude のセッション

/** claude.exe のうち、Claude Code の CLI だけを残す（デスクトップアプリの claude.exe を外す）。 */
export function isCliClaude(commandLine) {
  const c = String(commandLine || "");
  if (!c) return false;
  if (/\\WindowsApps\\/i.test(c) || /--type=/.test(c)) return false;
  return true;
}

/** コマンドラインの --resume <id> を取り出す。無ければ null。 */
export function parseResumeId(commandLine) {
  const m = String(commandLine || "").match(/--resume[ =]"?([0-9a-fA-F-]{8,})"?/);
  return m ? m[1] : null;
}

/**
 * セッションの jsonl の先頭と末尾から、cwd と最終発言の日時を取る。
 * 末尾の行を優先する（途中で cwd を変えても最後の場所を取る）。末尾が切れた 1 行目は JSON として読めないので捨てる。
 */
export function sessionInfoFromChunks(headText, tailText) {
  const parse = (text) =>
    String(text || "")
      .split(/\r?\n/)
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  const head = parse(headText);
  const tail = parse(tailText);
  const all = [...head, ...tail];
  // セッションを始めたフォルダ（最初の cwd）を正とし、途中で変わっていれば最後の cwd も使用中とみなす
  const first = all.find((o) => typeof o.cwd === "string");
  let last = null;
  for (let i = all.length - 1; i >= 0 && !last; i--) if (typeof all[i].cwd === "string") last = all[i];
  const cwd = first ? first.cwd : null;
  let lastAt = null;
  for (let i = all.length - 1; i >= 0 && !lastAt; i--) {
    const o = all[i];
    if ((o.type === "user" || o.type === "assistant") && typeof o.timestamp === "string") lastAt = o.timestamp;
  }
  const cwds = [...new Set([first, last].filter(Boolean).map((o) => toSlash(o.cwd)))];
  return { cwd: cwd ? toSlash(cwd) : null, cwds, lastAt };
}

/** そのパス（またはその下）を cwd に持つセッション。cwds（最初と最後の cwd）のどちらかが入っていれば使用中とみなす。 */
export function sessionsFor(path, sessions) {
  return (sessions || []).filter((s) => (s.cwds && s.cwds.length ? s.cwds : [s.cwd]).some((c) => c && isUnder(c, path)));
}

/**
 * 作業フォルダを特定できない claude.exe があるとき、またはプロセス一覧を取れなかったときは、remove を止める。
 * info: listSessions() の結果。返す値: 止める理由（止めないなら null）
 */
export function unknownSessionsBlock(info, ignore = false) {
  if (ignore || !info) return null;
  if (!info.available) {
    return `Claude Code のプロセス一覧を取れませんでした${info.error ? `（${info.error}）` : ""}。どの worktree が使用中かわからないので、何も消さずに止めます`;
  }
  const n = (info.unknown || []).length;
  if (n === 0) return null;
  const pids = info.unknown.map((u) => u.pid).join(", ");
  return `作業フォルダを特定できない claude.exe が ${n} 個あります（PID ${pids}。--resume がないものなど）。どれかが消す対象の worktree で動いているかもしれないので、何も消さずに止めます`;
}

/** 中のファイルの最終更新が windowMs 以内なら使用中とみなす。latest: { mtimeMs, file, truncated } */
export function recentActivity(latest, { now = Date.now(), windowMs = 2 * 60 * 60 * 1000 } = {}) {
  if (!latest) return null;
  if (latest.mtimeMs != null && now - latest.mtimeMs < windowMs) {
    const mins = Math.max(0, Math.round((now - latest.mtimeMs) / 60000));
    return { active: true, reason: `${mins} 分前に中のファイル（${latest.file}）が更新されています` };
  }
  if (latest.truncated) return { active: true, reason: "ファイルが多すぎて、最近の更新がないことを確かめきれません" };
  return { active: false, reason: null };
}

/** git の出力のうち、削除の失敗を言っている行だけを拾う。 */
const DELETE_FAILURE_LINE = /failed to (delete|remove|unlink)|unable to (delete|remove|unlink)|could not (delete|remove|unlink)|cannot (delete|remove|unlink)/i;
const PERMISSION_WORDS = /permission denied|access is denied|アクセスが拒否|read-only|readonly|operation not permitted|\bEPERM\b|\bEACCES\b/i;

/** 行からパスの部分（引用符で囲んだ部分・ドライブ文字や / で始まる語）を取り除く。パスに混じった語で誤判定しないため。 */
export function stripPaths(line) {
  return String(line)
    .replace(/'[^']*'|"[^"]*"|`[^`]*`/g, " ")
    .replace(/(^|\s)(?:[A-Za-z]:[\\/]|[\\/]|\.{1,2}[\\/])\S*/g, " ");
}

/**
 * git worktree remove の失敗が、OneDrive などの権限・読み取り専用によるものか。強制削除はこのときだけ。
 * 出力全体ではなく、削除の失敗を言っている行だけを、パスを取り除いてから見る。
 */
export function isPermissionError(text) {
  return String(text || "")
    .split(/\r?\n/)
    .filter((l) => DELETE_FAILURE_LINE.test(stripPaths(l)))
    .some((l) => PERMISSION_WORDS.test(stripPaths(l)));
}

/** git や gh にそのまま渡してよいブランチ名か（先頭が - だとオプションとして読まれる）。 */
export function isSafeBranchName(branch) {
  return typeof branch === "string" && branch.length > 0 && !branch.startsWith("-");
}

/** 正の整数の PID か。 */
export function isValidPid(pid) {
  return Number.isInteger(pid) && pid > 0;
}

/**
 * 止める直前のプロセスが、一覧を取ったときと同じ claude.exe か。PID の使い回しで別のプロセスを止めないため。
 * before: { pid, createdAt } / now: { pid, name, createdAt }（今の Win32_Process。無ければ null）
 */
export function sameProcess(before, now) {
  if (!before || !now || !isValidPid(before.pid)) return false;
  if (now.pid !== before.pid) return false;
  if (String(now.name || "").toLowerCase() !== "claude.exe") return false;
  return Boolean(before.createdAt) && before.createdAt === now.createdAt;
}

/** pwsh の版（$PSVersionTable.PSVersion の文字列）が 7.2 以上か。 */
export function pwshVersionOk(text) {
  const m = String(text || "").trim().match(/^(\d+)\.(\d+)/);
  if (!m) return false;
  const [maj, min] = [Number(m[1]), Number(m[2])];
  return maj > 7 || (maj === 7 && min >= 2);
}

// ---------------------------------------------------------------- 表示

/** list-finished の表（Markdown）。 */
export function formatTable(rows) {
  const head = "| 区分 | パス | ブランチ | PR（マージ日） | 最終コミット | 未コミット / 未追跡 | セッション（PID・最終発言） | 理由 |";
  const sep = "| --- | --- | --- | --- | --- | --- | --- | --- |";
  const body = rows.map((r) => {
    const pr = r.pr && r.pr.number ? `#${r.pr.number}${r.pr.state === "merged" ? `（${day(r.pr.mergedAt)}）` : `（${r.pr.state}）`}` : "-";
    const ses = r.sessions && r.sessions.length ? r.sessions.map((s) => `${s.pid}・${day(s.lastAt)}`).join(", ") : "-";
    const chg = `${r.dirty ?? "?"} / ${r.untracked ?? "?"}${r.ignored ? `（settings.local.json の変更 ${r.ignored} 件は数えない）` : ""}`;
    const branch = r.branch || (r.headOnRef === false ? "(detached・どのブランチにもないコミット)" : "(detached)");
    return `| ${r.category} | ${r.path} | ${branch} | ${pr} | ${day(r.lastCommitAt)} | ${chg} | ${ses} | ${r.reason} |`;
  });
  return [head, sep, ...body].join("\n");
}

/** 区分ごとの件数。 */
export function countByCategory(rows) {
  const c = { merged: 0, "stale-detached": 0, active: 0, unknown: 0 };
  for (const r of rows) c[r.category] = (c[r.category] || 0) + 1;
  return c;
}

/**
 * 引数を読む。bool は --x、値は --x v か --x=v。値のフラグは繰り返すと配列にたまる（multi に入れたもの）。
 * 位置引数は _ に入る。知らないフラグは unknown に入れる（呼び出し側で止める）。
 */
export function parseArgs(argv, { bools = [], values = [], multi = [] } = {}) {
  const out = { _: [], unknown: [] };
  for (const k of multi) out[k] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      out._.push(a);
      continue;
    }
    const eq = a.indexOf("=");
    const name = eq > 0 ? a.slice(2, eq) : a.slice(2);
    if (bools.includes(name)) out[name] = true;
    else if (values.includes(name) || multi.includes(name)) {
      const v = eq > 0 ? a.slice(eq + 1) : argv[++i];
      if (v === undefined) out.unknown.push(a);
      else if (multi.includes(name)) out[name].push(v);
      else out[name] = v;
    } else out.unknown.push(a);
  }
  return out;
}
