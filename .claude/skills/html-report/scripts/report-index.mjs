#!/usr/bin/env node
// report-index.mjs — 報告書の一覧表（報告書 1 件を 1 行で記録する表）の行を作り、手元の報告書と突き合わせる。
//
//   add <HTML>        HTML から 1 行の JSON を作って標準出力に出す。--store file のときだけ index.json に書く
//   scan              手元の報告書を数える（--count・--untracked・--monthly・--json）
//   missing           一覧にない報告書を挙げる。1 件以上で終了コード 1（--count・--untracked・--monthly・--registered）
//   seed              Artifact の一覧と Note の控えと手元の HTML を突き合わせ、最初の一覧を作る
//   export            行の配列を検証し、index.json にキーの順で書く
//   check-page <HTML> 使い続ける道具の画面が 4 つの条件を満たすかを見る
//   review            一覧表の写しから、外す候補を見直す行を挙げる。判定はせず、終了コードは常に 0（--json・--now・--index）
//
// 一覧表の書き込み先は索引の Artifact のデータベースで、書けるのは Claude Code の ArtifactData ツールだけである。
// そのため、このスクリプトがファイルに書くのは --store file・export・seed の --out のときだけにする。
// PC ごとの場所は ~/.claude/project-roots.json と環境変数 CLAUDE_HARNESS_MONTHLY_DIR から読む。
// 終了コード: 0 は正常、1 は検査で見つかったもの（missing の件数・check-page の不合格・行の誤り）、2 は使い方の誤り。

import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PROJECTS_FILE, ProjectsConfigError, defaultRootsFile, resolveProjects } from "../../../../automation/projects.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
// index.json は、このリポジトリの報告書フォルダに置く。フォルダの場所はプロジェクトの一覧から引く
const HOME_PROJECT = "claude-dotfiles";

export const KINDS = ["判断", "質問", "調査", "進捗", "画面検証", "計画書", "UI/UX案", "道具", "不明"];
export const CLASSES = ["record", "tool"];
// retired は索引から外した行である。行を消さないのは、手元の HTML が残る限り missing が登録もれに数え直すためである
export const STATUSES = ["current", "superseded", "retired"];
// 読み手が読んだ後にすること。種類（kind）は作るときの手順の分け方で、報告書の冒頭の印と検査につながるので、分類は別の項目に持つ
export const PURPOSES = ["回覧", "判断", "解説", "見本品", "道具", "未分類"];
export const RETIRED_REASONS = ["回覧", "判断済み", "古い解説", "使わない見本品"];
const PURPOSE_OF_KIND = {
  調査: "回覧",
  進捗: "回覧",
  画面検証: "回覧",
  判断: "判断",
  質問: "判断",
  計画書: "判断",
  "UI/UX案": "見本品",
  道具: "道具",
  不明: "未分類",
};
// 回覧の行は索引に載せないので、作った時点で外す
const RETIRE_ON_ADD = { 回覧: "回覧" };
// review が挙げる目安の日数。未分類は日数によらず挙げる
const REVIEW_AFTER_DAYS = { 判断: 14, 解説: 30, 見本品: 30 };
// 空は、突き合わせを通らずに足した行（add）を表す。path-name は、Note のパスがどのプロジェクトの場所にも
// 入らず（別の clone や worktree）、ファイル名だけで手元の HTML と合わせたことを表す
export const MATCHES = ["", "url", "path", "path-name", "title", "title-date", "none"];
// 報告書の冒頭の印と Note の末尾の種類には、一覧表の種類にない語も使われてきた。近い種類に寄せる
export const KIND_ALIASES = {
  計画: "計画書",
  検証: "画面検証",
  試験の結果: "画面検証",
  判断の報告書: "判断",
  推奨: "判断",
  比較の報告: "判断",
  調査と判断: "判断",
  調査と変更の報告: "進捗",
  答えから起票: "計画書",
  レポート: "不明",
};

export function normalizeKind(text) {
  const t = String(text ?? "").normalize("NFKC").replace(/\s+/g, "");
  if (KINDS.includes(t)) return t;
  return KIND_ALIASES[t] ?? "不明";
}
export function purposeOfKind(kind) {
  return PURPOSE_OF_KIND[kind] ?? "未分類";
}

export const FIELDS = ["key", "project", "date", "title", "kind", "class", "localPath", "artifactUrl", "noteId", "match", "purpose", "status", "supersededBy", "retiredReason", "registeredAt"];
// purpose を任意にするのは、データベースの既存の行がまだ持たないためである。空なら normalizeRow が種類から決める
const OPTIONAL_FIELDS = new Set(["localPath", "artifactUrl", "noteId", "match", "purpose", "supersededBy", "retiredReason"]);

// データベースのキーに使える文字と長さの上限
export const KEY_RE = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;
const PROJECT_RE = /^[a-z0-9][a-z0-9-]*$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const REPORT_FILE_RE = /^(\d{4}-\d{2}-\d{2})-(.+)\.html$/;
export const MONTHLY_FILE_RE = /^(\d{4}-\d{2})-(.+)\.html$/;
export const ARTIFACT_URL_RE = /^https:\/\/claude\.ai\/artifact\/([A-Za-z0-9_\-.~:@+]+)\/?(?:[?#].*)?$/;
export const LEGACY_URL_RE = /^https:\/\/claude\.ai\/code\/artifact\/([0-9A-Fa-f-]{36})\/?(?:[?#].*)?$/;
// 月次の報告書はリポジトリの外にあるので、プロジェクトの一覧に無い名前で行を作る
export const MONTHLY_PROJECT = "monthly";
// 突き合わせでプロジェクトを決められなかった Artifact の行に入れる名前
export const UNKNOWN_PROJECT = "unknown";
// 題で合わせるとき、Artifact の更新日が HTML の日付から何日後までなら同じものとみなすか
const TITLE_DATE_WINDOW_DAYS = 14;
// Artifact の更新日は UTC の日付で届き、HTML の名前の日付は手元の日付で付く。日本時間の朝に出した報告書は、
// 更新日が前の日になるので、1 日前までは同じ日として扱う
const TITLE_DATE_SLACK_DAYS = 1;
// le-note.mjs が Note の末尾に書く定型文。これを持たない Note は報告書の控えではないので読まない
const NOTE_FOOTER_RE = /^(.+?) · (\d{4}-\d{2}-\d{2}) · Claude Code が HTML で出した判断材料の控え。/;

const IS_WIN = process.platform === "win32";
const toSlash = (p) => p.replace(/\\/g, "/");
const samePathKey = (p) => (IS_WIN ? toSlash(p).toLowerCase() : toSlash(p));

// ───────────────────────── 行の形 ─────────────────────────

export function artifactIdOf(url) {
  return typeof url === "string" ? url.match(ARTIFACT_URL_RE)?.[1] ?? null : null;
}

export function canonicalArtifactUrl(url) {
  const id = artifactIdOf(url);
  return id ? `https://claude.ai/artifact/${id}` : null;
}

export function recordKey(project, localPath) {
  return `${project}__${basename(toSlash(localPath)).replace(/\.html$/i, "")}`;
}

function validDate(s) {
  if (typeof s !== "string" || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// 足りない任意の項目を空にし、項目の順をそろえる。書き出しの差分を行の中身の変化だけにするためである
export function normalizeRow(row) {
  const out = {};
  for (const f of FIELDS) out[f] = row[f] ?? (OPTIONAL_FIELDS.has(f) ? "" : row[f]);
  if (!out.purpose) out.purpose = defaultPurpose(out);
  return out;
}

// 道具は使い続ける道具の行だけの分類なので、種類が道具でも記録の行には当てない
function defaultPurpose(row) {
  if (row.class === "tool") return "道具";
  const p = purposeOfKind(row.kind);
  return p === "道具" ? "未分類" : p;
}

// 行の誤りを文で返す。空の配列なら正しい
export function validateRow(row) {
  const problems = [];
  if (!row || typeof row !== "object" || Array.isArray(row)) return ["行が {} の形ではありません"];
  const unknown = Object.keys(row).filter((k) => !FIELDS.includes(k));
  if (unknown.length) problems.push(`知らない項目があります: ${unknown.join(", ")}`);
  for (const f of FIELDS) {
    const v = row[f];
    if (v === undefined && OPTIONAL_FIELDS.has(f)) continue;
    if (typeof v !== "string") problems.push(`${f} は文字列で書きます`);
    else if (!OPTIONAL_FIELDS.has(f) && !v) problems.push(`${f} が空です`);
  }
  if (problems.length) return problems;
  const r = normalizeRow(row);
  if (!KEY_RE.test(r.key)) problems.push(`key「${r.key}」に使えない文字があるか、200 字を超えています（英数字と _ - . ~ : @ + だけ）`);
  if (!PROJECT_RE.test(r.project)) problems.push(`project「${r.project}」は英小文字・数字・ハイフンで書きます`);
  if (!validDate(r.date)) problems.push(`date「${r.date}」は YYYY-MM-DD の実在する日付で書きます`);
  if (!KINDS.includes(r.kind)) problems.push(`kind「${r.kind}」は ${KINDS.join("・")} のどれかにします`);
  if (!CLASSES.includes(r.class)) problems.push(`class「${r.class}」は record か tool にします`);
  if (!STATUSES.includes(r.status)) problems.push(`status「${r.status}」は ${STATUSES.join("・")} のどれかにします`);
  if (!PURPOSES.includes(r.purpose)) problems.push(`purpose「${r.purpose}」は ${PURPOSES.join("・")} のどれかにします`);
  else if (r.class === "tool" && r.purpose !== "道具") problems.push(`使い続ける道具の行の purpose は道具にします（いまは「${r.purpose}」）`);
  else if (r.class !== "tool" && r.purpose === "道具") problems.push("purpose の道具は、使い続ける道具の行（class が tool）だけに使います");
  if (!MATCHES.includes(r.match)) problems.push(`match「${r.match}」は ${MATCHES.filter(Boolean).join("・")} か空にします`);
  if (r.artifactUrl && !artifactIdOf(r.artifactUrl)) problems.push(`artifactUrl「${r.artifactUrl}」は https://claude.ai/artifact/<id> の形で書きます`);
  if (r.localPath) {
    const p = r.localPath;
    if (p.includes("\\") || p.startsWith("/") || /^[A-Za-z]:/.test(p) || p.split("/").includes("..")) problems.push(`localPath「${p}」は、プロジェクトのルートからの相対パスを / で区切って書きます`);
    if (!/\.html$/i.test(p)) problems.push(`localPath「${p}」は .html のファイルを指します`);
  }
  if (Number.isNaN(Date.parse(r.registeredAt)) || !r.registeredAt.includes("T")) problems.push(`registeredAt「${r.registeredAt}」は ISO の日時で書きます`);
  if (r.status === "superseded") {
    if (!KEY_RE.test(r.supersededBy)) problems.push("status が superseded のときは、置き換えた行のキーを supersededBy に書きます");
    else if (r.supersededBy === r.key) problems.push("supersededBy に自分のキーは書けません");
  } else if (r.supersededBy) {
    problems.push(`status が ${r.status} のときは supersededBy を空にします`);
  }
  if (r.status === "retired") {
    if (r.class === "tool") problems.push("使い続ける道具の行は retired にできません");
    if (!RETIRED_REASONS.includes(r.retiredReason)) problems.push(`status が retired のときは、retiredReason を ${RETIRED_REASONS.join("・")} のどれかにします${r.retiredReason ? `（いまは「${r.retiredReason}」）` : ""}`);
  } else if (r.retiredReason) {
    problems.push(`status が ${r.status} のときは retiredReason を空にします`);
  }
  if (r.class === "tool") {
    if (!/^tool__.+/.test(r.key)) problems.push(`使い続ける道具の key は tool__<名前> にします（いまは「${r.key}」）`);
  } else if (r.localPath) {
    const want = recordKey(r.project, r.localPath);
    if (r.key !== want) problems.push(`手元に HTML がある行の key は「${want}」にします（いまは「${r.key}」）`);
  } else {
    const id = artifactIdOf(r.artifactUrl);
    if (!id) problems.push("手元に HTML がない行は、artifactUrl が要ります");
    else if (r.key !== `artifact__${id}`) problems.push(`手元に HTML がない行の key は「artifact__${id}」にします（いまは「${r.key}」）`);
  }
  return problems;
}

// ArtifactData の list の結果（{ id, data }）と、行そのものの両方を受ける
export function rowsFromInput(parsed) {
  const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.rows) ? parsed.rows : null;
  if (!list) throw new UsageError("入力は、行の配列か、{ id, data } の配列か、rows を持つ {} にします");
  return list.map((item, i) => {
    if (item && typeof item === "object" && item.data && typeof item.data === "object" && typeof item.id === "string") {
      const row = { ...item.data };
      if (row.key === undefined) row.key = item.id;
      else if (row.key !== item.id) throw new UsageError(`${i + 1} 番目の id「${item.id}」と data.key「${row.key}」が違います`);
      return row;
    }
    return item;
  });
}

// 同じ入力からは同じ中身を書く。asOf は書いた時刻ではなく、行の registeredAt の最大にする
export function formatIndex(rows) {
  const sorted = rows.map(normalizeRow).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const asOf = sorted.reduce((m, r) => (r.registeredAt > m ? r.registeredAt : m), "");
  const body = sorted.length ? `[\n${sorted.map((r) => `    ${JSON.stringify(r)}`).join(",\n")}\n  ]` : "[]";
  return `{\n  "asOf": ${JSON.stringify(asOf)},\n  "count": ${sorted.length},\n  "rows": ${body}\n}\n`;
}

export function formatRowsArray(rows) {
  const sorted = rows.map(normalizeRow).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return sorted.length ? `[\n${sorted.map((r) => `  ${JSON.stringify(r)}`).join(",\n")}\n]\n` : "[]\n";
}

// 全行を確かめてから書く。途中で止めると、半分だけ書いた index.json が残るため
export function checkRows(rows) {
  const problems = [];
  const seen = new Set();
  rows.forEach((row, i) => {
    for (const p of validateRow(row)) problems.push(`${i + 1} 番目（${row?.key ?? "key なし"}）: ${p}`);
    if (row?.key !== undefined) {
      if (seen.has(row.key)) problems.push(`${i + 1} 番目: key「${row.key}」が前の行と重なっています`);
      seen.add(row.key);
    }
  });
  return problems;
}

// 外すかどうかは中身を読まないと決められないので、ここでは日数で候補を挙げるだけにする。
// 目安の日数ちょうどの行は挙げず、超えた行から挙げる
export function reviewRows(rows, now) {
  const today = dayNumber(now);
  const out = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object" || !validDate(raw.date)) continue;
    const r = normalizeRow(raw);
    if (r.status !== "current") continue;
    const ageDays = today - dayNumber(r.date);
    const limit = REVIEW_AFTER_DAYS[r.purpose];
    // 回覧は登録の時点で外す決まりなので、current に残っていれば日数によらず挙げる
    if (r.purpose === "未分類" || r.purpose === "回覧" || (limit !== undefined && ageDays > limit)) {
      out.push({ key: r.key, project: r.project, date: r.date, title: r.title, purpose: r.purpose, ageDays, limitDays: limit ?? null });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

// ───────────────────────── 場所 ─────────────────────────

class UsageError extends Error {}

export function monthlyDir(env = process.env) {
  if (env.CLAUDE_HARNESS_MONTHLY_DIR) return resolve(env.CLAUDE_HARNESS_MONTHLY_DIR);
  // 月次の確認は Windows の定時実行で動くので、LOCALAPPDATA の無い OS では置き場も無いものとして扱う
  return env.LOCALAPPDATA ? join(env.LOCALAPPDATA, "claude-harness-monthly") : null;
}

export function defaultIndexFile(projects) {
  const home = projects.find((p) => p.name === HOME_PROJECT);
  if (!home) throw new UsageError(`プロジェクトの一覧に ${HOME_PROJECT} がないので、index.json の場所が決まりません。--index でパスを渡します`);
  return join(REPO_ROOT, home.reportDir, "index.json");
}

function isInside(parent, child) {
  const rel = relative(samePathKey(parent), samePathKey(child));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function localDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// 月次の報告書は名前に月しか持たない。作った日が同じ月ならその日、違えば月の 1 日にする
function monthlyDate(month, abs) {
  try {
    const d = localDate(statSync(abs).mtime);
    if (d.startsWith(month)) return d;
  } catch { /* 読めなければ月の 1 日 */ }
  return `${month}-01`;
}

function trackedSet(root, reportDir, warnings, name) {
  if (!existsSync(join(root, ".git"))) return null;
  const r = spawnSync("git", ["-C", root, "ls-files", "-z", "--", reportDir], { encoding: "utf8" });
  if (r.status !== 0) {
    warnings.push(`${name}: git ls-files が失敗したので、追跡の有無を決めていません（${(r.stderr || "").trim()}）`);
    return null;
  }
  return new Set(r.stdout.split("\0").filter(Boolean).map((p) => samePathKey(p)));
}

// 報告書フォルダの直下だけを見る。中を再帰しないので、worktree の複製と報告書でない HTML は数えない
// 数えられなかったプロジェクトや置き場は skipped に入れる。数だけを読む側が、0 本と数えられなかったことを取り違えないためである
// 休止中（dormant）のプロジェクトは、場所や報告書のフォルダが無くても skipped に入れず、警告も出さない。
// 休止中は報告書が増えないので、数えられないことを毎回知らせても直す人がいないためである。フォルダがあれば、すでにある報告書を索引から落とさないよう数える
export function scanReports({ projects, monthly = false, monthlyFolder = monthlyDir() }) {
  const files = [];
  const warnings = [];
  const skipped = [];
  const skip = (name, reason) => {
    skipped.push({ name, reason });
    warnings.push(`${name}: ${reason}`);
  };
  if (monthly) {
    if (!monthlyFolder) {
      skip(MONTHLY_PROJECT, "月次の置き場が決まっていません（環境変数 CLAUDE_HARNESS_MONTHLY_DIR も LOCALAPPDATA もありません）");
    } else if (!existsSync(monthlyFolder)) {
      skip(MONTHLY_PROJECT, `月次の置き場 ${monthlyFolder} がないので数えていません`);
    } else {
      for (const ent of readdirSync(monthlyFolder, { withFileTypes: true })) {
        const m = ent.isFile() && ent.name.match(MONTHLY_FILE_RE);
        if (!m) continue;
        const abs = join(monthlyFolder, ent.name);
        files.push({ project: MONTHLY_PROJECT, root: monthlyFolder, localPath: ent.name, abs, date: monthlyDate(m[1], abs), tracked: null });
      }
    }
    return { files, warnings, skipped };
  }
  for (const p of projects) {
    if (p.dormant && !(p.root && existsSync(join(p.root, p.reportDir)))) continue;
    if (!p.root) {
      skip(p.name, "この PC での場所が未設定なので数えていません（~/.claude/project-roots.json に書きます）");
      continue;
    }
    if (!existsSync(p.root)) {
      skip(p.name, `場所 ${p.root} がないので数えていません`);
      continue;
    }
    const gitPath = join(p.root, ".git");
    if (existsSync(gitPath) && lstatSync(gitPath).isFile()) {
      warnings.push(`${p.name}: 場所 ${p.root} は worktree です。main の checkout の場所を書くと、作業中の複製を数えずに済みます`);
    }
    const dir = join(p.root, p.reportDir);
    if (!existsSync(dir)) {
      skip(p.name, `報告書のフォルダ ${p.reportDir} がないので数えていません`);
      continue;
    }
    const tracked = trackedSet(p.root, p.reportDir, warnings, p.name);
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const m = ent.isFile() && ent.name.match(REPORT_FILE_RE);
      if (!m) continue;
      const localPath = `${p.reportDir}/${ent.name}`;
      files.push({
        project: p.name,
        root: p.root,
        localPath,
        abs: join(dir, ent.name),
        date: m[1],
        tracked: tracked ? tracked.has(samePathKey(localPath)) : null,
      });
    }
  }
  files.sort((a, b) => (a.project + "\n" + a.localPath < b.project + "\n" + b.localPath ? -1 : 1));
  return { files, warnings, skipped };
}

export function registeredMatcher(rows) {
  const pairs = new Set();
  const keys = new Set();
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    if (typeof r.key === "string") keys.add(r.key);
    if (typeof r.project === "string" && typeof r.localPath === "string" && r.localPath) pairs.add(`${r.project}\n${samePathKey(r.localPath)}`);
  }
  return (f) => pairs.has(`${f.project}\n${samePathKey(f.localPath)}`) || keys.has(recordKey(f.project, f.localPath));
}

function readJsonFile(file, what) {
  try {
    return JSON.parse(readFileSync(file, "utf8").replace(/^﻿/, ""));
  } catch (e) {
    throw new UsageError(`${what}が読めません: ${file}（${e.code ?? e.message}）`);
  }
}

// ───────────────────────── HTML ─────────────────────────

// 範囲外の番号（&#99999999; など）は fromCodePoint が例外を投げるので、元の文字列のまま残す
function codePoint(whole, n) {
  return Number.isInteger(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
}

function decodeEntities(s) {
  return s
    .replace(/&#(\d+);/g, (whole, n) => codePoint(whole, Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (whole, n) => codePoint(whole, parseInt(n, 16)))
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");
}

export function readHtmlMeta(html) {
  const t = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = t ? decodeEntities(t[1]).replace(/\s+/g, " ").trim() : "";
  // ひな形の冒頭の印 <span class="chip kind">判断</span> から種類を読む
  const k = html.match(/<span[^>]*class="[^"]*\bchip\b[^"]*\bkind\b[^"]*"[^>]*>([^<]*)<\/span>/i) ?? html.match(/<span[^>]*class="[^"]*\bkind\b[^"]*\bchip\b[^"]*"[^>]*>([^<]*)<\/span>/i);
  const kindText = k ? decodeEntities(k[1]).trim() : "";
  const kind = kindText ? normalizeKind(kindText) : "";
  return { title, kind: kind === "不明" ? "" : kind };
}

// git の作業ツリーの直下と、origin の owner/name。git の管理外なら null
export function gitInfo(dir) {
  const top = spawnSync("git", ["-C", dir, "rev-parse", "--show-toplevel"], { encoding: "utf8" });
  if (top.status !== 0) return null;
  const origin = spawnSync("git", ["-C", dir, "remote", "get-url", "origin"], { encoding: "utf8" });
  return { toplevel: resolve(top.stdout.trim()), repo: origin.status === 0 ? repoOfRemote(origin.stdout.trim()) : null };
}

export function repoOfRemote(url) {
  const parts = String(url).replace(/\.git\/?$/i, "").split(/[/:]/).filter(Boolean);
  return parts.length >= 2 ? `${parts[parts.length - 2]}/${parts[parts.length - 1]}` : null;
}

// パスの中の reportDir の位置から、プロジェクトの直下からの相対パスを作る。含まなければ null
function localPathByReportDir(abs, reportDir) {
  const p = toSlash(abs);
  const at = samePathKey(p).lastIndexOf(`/${samePathKey(reportDir)}/`);
  return at < 0 ? null : p.slice(at + 1);
}

// 報告書は作業中の worktree に保存されることが多く、そのパスは場所の設定（main の checkout）の中に入らない。
// そのため、場所の設定の中にないときは、git の作業ツリーの直下か、パスの中の reportDir の位置から相対パスを決める
function locate(abs, projects, monthlyFolder, projectName) {
  if (projectName === MONTHLY_PROJECT) {
    if (!monthlyFolder || !isInside(monthlyFolder, abs)) throw new UsageError(`${abs} は月次の報告書の置き場 ${monthlyFolder ?? "（未設定）"} の中にありません`);
    return { project: MONTHLY_PROJECT, localPath: toSlash(relative(monthlyFolder, abs)) };
  }
  if (projectName) {
    const p = projects.find((x) => x.name === projectName);
    if (!p) throw new UsageError(`プロジェクトの一覧に「${projectName}」がありません`);
    if (p.root && isInside(p.root, abs)) return { project: p.name, localPath: toSlash(relative(p.root, abs)) };
    const git = gitInfo(dirname(abs));
    if (git && isInside(git.toplevel, abs)) return { project: p.name, localPath: toSlash(relative(git.toplevel, abs)) };
    const byDir = localPathByReportDir(abs, p.reportDir);
    if (byDir) return { project: p.name, localPath: byDir };
    throw new UsageError(`${abs} は ${projectName} の場所の中になく、git の作業ツリーにも、報告書のフォルダ ${p.reportDir} にも入っていません`);
  }
  if (monthlyFolder && isInside(monthlyFolder, abs)) return { project: MONTHLY_PROJECT, localPath: toSlash(relative(monthlyFolder, abs)) };
  const hits = projects.filter((p) => p.root && isInside(p.root, abs)).sort((a, b) => b.root.length - a.root.length);
  if (hits.length) return { project: hits[0].name, localPath: toSlash(relative(hits[0].root, abs)) };
  const git = gitInfo(dirname(abs));
  const byRepo = git?.repo ? projects.find((p) => p.repo && p.repo.toLowerCase() === git.repo.toLowerCase()) : null;
  if (byRepo && isInside(git.toplevel, abs)) return { project: byRepo.name, localPath: toSlash(relative(git.toplevel, abs)) };
  const dirs = projects.filter((p) => localPathByReportDir(abs, p.reportDir)).map((p) => p.name);
  const hint = dirs.length ? `（報告書のフォルダの形からは ${dirs.join("・")} の候補があります）` : "";
  throw new UsageError(`${abs} のプロジェクトを決められません。場所の設定の中になく、git の origin もプロジェクトの一覧の repo と合いません${hint}。--project で名前を渡します`);
}

export function buildRow({ file, projects, monthlyFolder = monthlyDir(), project, kind, purpose, tool, url, note, now = new Date() }) {
  const abs = resolve(file);
  if (!existsSync(abs)) throw new UsageError(`HTML がありません: ${abs}`);
  const meta = readHtmlMeta(readFileSync(abs, "utf8"));
  if (!meta.title) throw new UsageError(`${abs} に <title> がありません`);
  const where = locate(abs, projects, monthlyFolder, project);
  const name = basename(abs);
  let date;
  if (tool) {
    date = localDate(now);
  } else if (where.project === MONTHLY_PROJECT) {
    const m = name.match(MONTHLY_FILE_RE);
    if (!m) throw new UsageError(`月次の報告書の名前は YYYY-MM-<名前>.html にします: ${name}`);
    date = monthlyDate(m[1], abs);
  } else {
    const m = name.match(REPORT_FILE_RE);
    if (!m) throw new UsageError(`報告書の名前は YYYY-MM-DD-<名前>.html にします: ${name}（使い続ける道具なら --tool <名前> を付けます）`);
    date = m[1];
  }
  let artifactUrl = "";
  if (url) {
    artifactUrl = canonicalArtifactUrl(url);
    if (!artifactUrl) throw new UsageError(`--url は https://claude.ai/artifact/<id> の形で渡します: ${url}`);
  }
  const cls = tool ? "tool" : "record";
  const row = normalizeRow({
    key: tool ? `tool__${tool}` : recordKey(where.project, where.localPath),
    project: where.project,
    date,
    title: meta.title,
    kind: kind || meta.kind || (tool ? "道具" : "不明"),
    class: cls,
    localPath: where.localPath,
    artifactUrl,
    noteId: note ?? "",
    match: "",
    purpose: purpose ?? "",
    status: "current",
    supersededBy: "",
    registeredAt: now.toISOString(),
  });
  if (cls === "record" && RETIRE_ON_ADD[row.purpose]) {
    row.status = "retired";
    row.retiredReason = RETIRE_ON_ADD[row.purpose];
  }
  const problems = validateRow(row);
  if (problems.length) throw new RowError(problems);
  return row;
}

class RowError extends Error {
  constructor(problems) {
    super(problems.join("\n"));
    this.problems = problems;
  }
}

function readIndexRows(file) {
  if (!existsSync(file)) return [];
  return rowsFromInput(readJsonFile(file, "index.json"));
}

export function writeIndex(file, rows) {
  const problems = checkRows(rows);
  if (problems.length) throw new RowError(problems);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, formatIndex(rows));
}

// ───────────────────────── 突き合わせ ─────────────────────────

const DATE_IN_TITLE_RE = /\d{4}\s*[-/.年]\s*\d{1,2}(?:\s*[-/.月]\s*\d{1,2}\s*日?)?/g;

export function normalizeTitle(s) {
  return String(s ?? "").normalize("NFKC").toLowerCase().replace(DATE_IN_TITLE_RE, "").replace(/[\s\p{P}\p{S}]+/gu, "");
}

function sectionFirstLine(lines, heading) {
  const i = lines.findIndex((l) => l.trim() === heading);
  if (i < 0) return "";
  for (let j = i + 1; j < lines.length; j++) {
    const l = lines[j].trim();
    if (l.startsWith("## ")) return "";
    if (l) return l;
  }
  return "";
}

// life-editor から読んだ Note の本文は、見出しの記号と改行が外れ、欄が空白 2 つで並んだ 1 行になる。
// 書いたときの Markdown の形（## URL と改行）も読めるようにしておく
const FLAT_URL_RE = /^\s*URL\s+(\S+)/;
// 種類は空白 2 つを含まないので、最後の欄の区切りのあとから定型文までを種類として読む
const FLAT_FOOTER_RE = /(?:^|\s)(\S(?:(?!\s{2})[^\n])*?) · (\d{4}-\d{2}-\d{2}) · Claude Code が HTML で出した判断材料の控え。[^\n]*$/;
const FLAT_FILE_RE = /(?:^|\s)ファイル\s+((?:[A-Za-z]:[\\/]|\/).+?\.html)(?=\s|$)/gi;

// 控えの Note から URL・ファイルの欄・種類を読む。定型文を持たない Note は null
export function parseNote(note) {
  const content = String(note?.content ?? "").replace(/\r\n/g, "\n").trim();
  const lines = content.split("\n");
  const markdown = lines.some((l) => l.trim() === "## URL");
  let footer;
  if (markdown) {
    const last = [...lines].reverse().find((l) => l.trim());
    footer = last?.trim().match(NOTE_FOOTER_RE);
  } else {
    footer = content.match(FLAT_FOOTER_RE);
  }
  if (!footer) return null;
  const rawUrl = markdown ? sectionFirstLine(lines, "## URL") : content.match(FLAT_URL_RE)?.[1] ?? "";
  let path = markdown ? sectionFirstLine(lines, "## ファイル") : [...content.matchAll(FLAT_FILE_RE)].at(-1)?.[1] ?? "";
  let urlKind = "other";
  let artifactUrl = canonicalArtifactUrl(rawUrl);
  let legacyId = null;
  if (artifactUrl) urlKind = "artifact";
  else if (LEGACY_URL_RE.test(rawUrl)) {
    urlKind = "legacy";
    legacyId = rawUrl.match(LEGACY_URL_RE)[1].toLowerCase();
  } else if (/^file:\/\//i.test(rawUrl)) {
    urlKind = "file";
    if (!path) {
      try { path = fileURLToPath(rawUrl); } catch { /* 読めない file URL は飛ばす */ }
    }
  }
  return {
    id: String(note.id),
    title: String(note.title ?? ""),
    kind: normalizeKind(footer[1]),
    rawUrl,
    urlKind,
    artifactUrl,
    legacyId,
    path,
  };
}

// 絶対パスを、場所の設定にあるプロジェクトと、そのルートからの相対パスに直す。どこにも入らなければ null
export function projectOfPath(path, projects) {
  if (!path || !isAbsolute(path) && !/^[A-Za-z]:[\\/]/.test(path)) return null;
  const hits = projects.filter((p) => p.root && isInside(p.root, path)).sort((a, b) => b.root.length - a.root.length);
  if (!hits.length) return null;
  return { project: hits[0].name, localPath: toSlash(relative(samePathKey(hits[0].root), samePathKey(path))) };
}

// パスからプロジェクトを決める。場所の設定で決まらなければ、パスの中の報告書フォルダの位置で決める。決められなければ null
export function inferProject(path, projects) {
  if (!path) return null;
  const located = projectOfPath(path, projects);
  if (located) return located.project;
  const p = `/${samePathKey(path)}`;
  const byName = projects.filter((x) => p.includes(`/${x.name.toLowerCase()}/${x.reportDir.toLowerCase()}/`));
  if (byName.length === 1) return byName[0].name;
  const byDir = projects.filter((x) => p.includes(`/${x.reportDir.toLowerCase()}/`));
  if (!byDir.length) return null;
  const longest = Math.max(...byDir.map((x) => x.reportDir.length));
  const top = byDir.filter((x) => x.reportDir.length === longest);
  return top.length === 1 ? top[0].name : null;
}

// 場所の設定で合えば path、別の clone や worktree のパスをファイル名で合わせたら path-name
export function matchLocalByPath(path, locals, projects) {
  if (!path) return null;
  const want = samePathKey(path);
  const exact = locals.find((f) => samePathKey(f.abs) === want);
  if (exact) return { file: exact, how: "path" };
  const located = projectOfPath(path, projects);
  if (located) {
    const hit = locals.find((f) => f.project === located.project && samePathKey(f.localPath) === located.localPath);
    if (hit) return { file: hit, how: "path" };
  }
  const base = samePathKey(basename(toSlash(path)));
  const same = locals.filter((f) => samePathKey(basename(toSlash(f.abs))) === base);
  if (same.length === 1) return { file: same[0], how: "path-name" };
  const proj = inferProject(path, projects);
  const narrowed = same.filter((f) => f.project === proj);
  return narrowed.length === 1 ? { file: narrowed[0], how: "path-name" } : null;
}

const dayNumber = (ymd) => Date.parse(`${ymd}T00:00:00Z`) / 86400000;

// Artifact の更新日は日付の部分だけを使う。時刻が 0 時にそろえて渡されるので、時差で日をずらさないためである
function artifactDate(s) {
  const head = String(s ?? "").slice(0, 10);
  if (validDate(head)) return head;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}

export function seedRows({ locals, artifacts, notes, legacyMap = {}, projects, now = new Date() }) {
  const registeredAt = now.toISOString();
  const arts = [];
  const artById = new Map();
  for (const a of artifacts) {
    const id = artifactIdOf(a?.url);
    if (!id) continue;
    const entry = { id, url: `https://claude.ai/artifact/${id}`, title: String(a.title ?? ""), date: artifactDate(a.updatedAt) };
    if (artById.has(id)) continue;
    artById.set(id, entry);
    arts.push(entry);
  }
  const legacy = new Map(Object.entries(legacyMap ?? {}).map(([k, v]) => [k.toLowerCase(), canonicalArtifactUrl(v)]));

  const parsedNotes = [];
  let skippedNotes = 0;
  for (const n of notes) {
    const p = parseNote(n);
    if (p) parsedNotes.push(p);
    else skippedNotes++;
  }

  const stats = { url: 0, path: 0, pathName: 0, title: 0, titleDate: 0, legacyResolved: 0, legacyUnresolved: 0, urlNotInList: 0 };
  // Note ごとに、URL で合った Artifact とパスで合った手元の HTML を持つ
  for (const n of parsedNotes) {
    if (n.urlKind === "legacy") {
      const mapped = legacy.get(n.legacyId);
      if (mapped) { n.artifactUrl = mapped; stats.legacyResolved++; } else stats.legacyUnresolved++;
    }
    const id = artifactIdOf(n.artifactUrl);
    n.art = id ? artById.get(id) ?? null : null;
    if (id && !n.art) stats.urlNotInList++;
    if (n.art) stats.url++;
    n.local = matchLocalByPath(n.path, locals, projects);
    if (n.local?.how === "path") stats.path++;
    if (n.local?.how === "path-name") stats.pathName++;
  }

  const notesByArt = new Map();
  const notesByLocal = new Map();
  for (const n of parsedNotes) {
    if (n.art) (notesByArt.get(n.art.id) ?? notesByArt.set(n.art.id, []).get(n.art.id)).push(n);
    if (n.local) (notesByLocal.get(n.local.file.abs) ?? notesByLocal.set(n.local.file.abs, []).get(n.local.file.abs)).push(n);
  }

  const claimed = new Set();
  const state = new Map();
  // ほかの HTML をパスで指す Note は、Artifact が同じでもこの HTML の Note にしない。その Note の行はパスで決まるためである
  const notesOfArtFor = (artId, abs) => (notesByArt.get(artId) ?? []).filter((n) => !n.local || n.local.file.abs === abs);
  for (const f of [...locals].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
    const meta = readHtmlMeta(readFileSync(f.abs, "utf8"));
    const viaNotes = notesByLocal.get(f.abs) ?? [];
    const match = !viaNotes.length ? "none" : viaNotes.some((n) => n.local.how === "path") ? "path" : "path-name";
    const s = { file: f, meta, notes: viaNotes, art: null, match };
    const art = viaNotes.map((n) => n.art).find((a) => a && !claimed.has(a.id));
    if (art) {
      s.art = art;
      claimed.add(art.id);
      // 同じ Artifact を指すほかの Note（パスの欄が無いものなど）も、この行の Note として数える
      s.notes = [...new Set([...viaNotes, ...notesOfArtFor(art.id, f.abs)])];
    }
    state.set(f.abs, s);
  }

  // 題で合わせる。完全一致を先に全部済ませ、そのあとで正規化を使う。正規化の誤りを完全一致より前に出さないためである。
  // どちらの段も、Artifact の更新日が HTML の日付の TITLE_DATE_SLACK_DAYS 日前から TITLE_DATE_WINDOW_DAYS 日後までのものだけを候補にする。
  // 候補の組は日の差が小さい順に決める。同じ題の HTML が複数あれば、Artifact の日付以前で最も新しい HTML が Artifact を取る
  for (const pass of ["title", "title-date"]) {
    const same = pass === "title" ? (s, a) => a.title.trim() === s.meta.title : (s, a) => {
      const want = normalizeTitle(s.meta.title);
      return Boolean(want) && normalizeTitle(a.title) === want;
    };
    const pairs = [];
    for (const s of state.values()) {
      if (s.art || !s.meta.title) continue;
      const from = dayNumber(s.file.date);
      for (const a of arts) {
        if (claimed.has(a.id) || !a.date || !same(s, a)) continue;
        const diff = dayNumber(a.date) - from;
        if (diff >= -TITLE_DATE_SLACK_DAYS && diff <= TITLE_DATE_WINDOW_DAYS) pairs.push({ s, a, gap: Math.max(diff, 0) });
      }
    }
    pairs.sort((x, y) => x.gap - y.gap
      || (x.s.file.date > y.s.file.date ? -1 : x.s.file.date < y.s.file.date ? 1 : 0)
      || (x.a.id < y.a.id ? -1 : x.a.id > y.a.id ? 1 : 0)
      || (x.s.file.abs < y.s.file.abs ? -1 : x.s.file.abs > y.s.file.abs ? 1 : 0));
    for (const { s, a } of pairs) {
      if (s.art || claimed.has(a.id)) continue;
      s.art = a;
      claimed.add(a.id);
      s.match = pass;
      s.notes = [...new Set([...s.notes, ...notesOfArtFor(a.id, s.file.abs)])];
      if (pass === "title") stats.title++;
      else stats.titleDate++;
    }
  }

  // 1 つの Note は 1 行にだけ入れる。先に合った行（パス、題の完全一致、正規化の順）が取り、後の行には入れずに残す
  const MATCH_ORDER = ["path", "path-name", "title", "title-date", "url", "none"];
  const drafts = [];
  for (const s of state.values()) {
    drafts.push({
      notes: s.notes,
      row: {
        key: recordKey(s.file.project, s.file.localPath),
        project: s.file.project,
        date: s.file.date,
        title: s.meta.title || basename(s.file.localPath, ".html"),
        kind: s.meta.kind || s.notes.map((n) => n.kind).find((k) => k !== "不明") || "不明",
        class: "record",
        localPath: s.file.localPath,
        artifactUrl: s.art?.url ?? "",
        match: s.match,
      },
    });
  }
  for (const a of arts) {
    if (claimed.has(a.id)) continue;
    const ns = notesByArt.get(a.id) ?? [];
    drafts.push({
      notes: ns,
      row: {
        key: `artifact__${a.id}`,
        project: ns.map((n) => inferProject(n.path, projects)).find(Boolean) ?? UNKNOWN_PROJECT,
        date: a.date || localDate(now),
        title: a.title || a.id,
        kind: ns.map((n) => n.kind).find((k) => k !== "不明") ?? "不明",
        class: "record",
        localPath: "",
        artifactUrl: a.url,
        match: ns.length ? "url" : "none",
      },
    });
  }
  drafts.sort((x, y) => MATCH_ORDER.indexOf(x.row.match) - MATCH_ORDER.indexOf(y.row.match)
    || (x.row.date < y.row.date ? -1 : x.row.date > y.row.date ? 1 : 0)
    || (x.row.key < y.row.key ? -1 : 1));

  const rows = [];
  const duplicateNotes = [];
  const usedNotes = new Set();
  for (const { notes: ns, row } of drafts) {
    const ids = [...new Set(ns.map((n) => n.id))];
    const fresh = ids.filter((id) => !usedNotes.has(id));
    const taken = ids.filter((id) => usedNotes.has(id));
    if (taken.length) duplicateNotes.push({ key: row.key, noteIds: taken, reason: "used-elsewhere" });
    if (fresh.length > 1) duplicateNotes.push({ key: row.key, noteIds: fresh, reason: "many-notes" });
    fresh.forEach((id) => usedNotes.add(id));
    // Note が全部ほかの行に取られた Artifact だけの行は、URL で合ったとは言えないので none にする
    const match = row.match === "url" && !fresh.length ? "none" : row.match;
    rows.push(normalizeRow({ ...row, match, noteId: fresh[0] ?? "", status: "current", supersededBy: "", registeredAt }));
  }

  // 同じ題の版違いは機械では置き換えの関係を決められないので、候補として人に渡す
  const groups = new Map();
  for (const r of rows) {
    const t = normalizeTitle(r.title);
    if (!t) continue;
    (groups.get(t) ?? groups.set(t, []).get(t)).push(r);
  }
  const supersededCandidates = [...groups.values()]
    .filter((g) => g.length > 1)
    .map((g) => {
      const sorted = [...g].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.key < b.key ? -1 : 1));
      return { title: sorted[sorted.length - 1].title, rows: sorted.map((r) => ({ key: r.key, date: r.date, localPath: r.localPath, artifactUrl: r.artifactUrl })) };
    })
    .sort((a, b) => (a.rows[0].date < b.rows[0].date ? -1 : 1));

  const unmatchedNotes = parsedNotes.filter((n) => !usedNotes.has(n.id)).map((n) => ({ id: n.id, title: n.title, url: n.rawUrl, path: n.path, legacy: n.urlKind === "legacy" && !n.art }));
  const byMatch = Object.fromEntries(MATCHES.filter(Boolean).map((m) => [m, rows.filter((r) => r.match === m).length]));
  return {
    rows,
    summary: {
      locals: locals.length,
      artifacts: arts.length,
      notes: parsedNotes.length,
      skippedNotes,
      stages: { url: stats.url, path: stats.path, pathName: stats.pathName, title: stats.title, titleDate: stats.titleDate },
      byMatch,
      legacy: { resolved: stats.legacyResolved, unresolved: stats.legacyUnresolved },
      urlNotInList: stats.urlNotInList,
    },
    duplicateNotes,
    unmatchedNotes,
    supersededCandidates,
  };
}

// ───────────────────────── 道具の画面 ─────────────────────────

const hasAttr = (html, name) => new RegExp(`<[A-Za-z][^>]*\\s${name}(?=[\\s=>/])`, "i").test(html);

export function checkPage(html) {
  const noComments = html.replace(/<!--[\s\S]*?-->/g, "");
  const absFetch = /\bfetch\s*\(\s*(['"`])\s*(?:https?:)?\/\//i.test(noComments) || /\bfetch\s*\(\s*new\s+URL\s*\(\s*(['"`])\s*(?:https?:)?\/\//i.test(noComments);
  const light = /:root\s*\{[^}]*--[\w-]+\s*:/.test(noComments) || /prefers-color-scheme\s*:\s*light/i.test(noComments) || /\[data-theme\s*=\s*["']?light/i.test(noComments);
  const dark = /prefers-color-scheme\s*:\s*dark/i.test(noComments) || /\[data-theme\s*=\s*["']?dark/i.test(noComments) || /\.dark\b[^{]*\{/.test(noComments);
  return [
    { id: "asof", ok: hasAttr(noComments, "data-asof"), label: "いつ時点のデータかを表示する data-asof の要素がある" },
    { id: "load-error", ok: hasAttr(noComments, "data-load-error"), label: "読み込みに失敗したときに出す data-load-error の要素がある" },
    { id: "no-absolute-fetch", ok: !absFetch, label: "絶対 URL への fetch がない" },
    { id: "light-dark", ok: light && dark, label: `ライトとダークの両方の色の定義がある${light && dark ? "" : `（${[light ? "" : "ライト", dark ? "" : "ダーク"].filter(Boolean).join("と")}が見つからない）`}` },
  ];
}

// ───────────────────────── コマンド ─────────────────────────

const VALUE_FLAGS = new Set(["projects", "roots", "index", "registered", "artifacts", "notes", "legacy-map", "out", "in", "project", "kind", "tool", "url", "note", "store", "purpose", "now"]);
const BOOL_FLAGS = new Set(["count", "untracked", "monthly", "json", "help", "allow-empty"]);

export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { out._.push(a); continue; }
    const key = a.slice(2);
    if (BOOL_FLAGS.has(key)) { out[key] = true; continue; }
    if (!VALUE_FLAGS.has(key)) throw new UsageError(`知らない引数です: ${a}`);
    const v = argv[i + 1];
    if (v === undefined || v.startsWith("--")) throw new UsageError(`${a} には値が要ります`);
    out[key] = v;
    i++;
  }
  return out;
}

const USAGE = `使い方: node report-index.mjs <コマンド> [引数]
  add <HTML> [--project 名前] [--kind 種類] [--purpose 読んだ後にすること] [--tool 名前] [--url Artifact の URL] [--note Note の ID] [--store file] [--index パス]
  scan [--count] [--untracked] [--monthly] [--json]
  missing [--count] [--untracked] [--monthly] [--registered 一覧の JSON] [--index パス]
  seed --artifacts JSON --notes JSON --out JSON [--legacy-map JSON] [--json]
  export [--in JSON]（無ければ標準入力） [--index パス] [--allow-empty]
  check-page <HTML> [--json]
  review [--index パス] [--now YYYY-MM-DD] [--json]
共通: [--projects プロジェクトの一覧] [--roots PC ごとの場所の設定]
月次の報告書の置き場は環境変数 CLAUDE_HARNESS_MONTHLY_DIR で差し替えられます。
scan と missing は、数えられなかったプロジェクトや置き場があると、数のあとにその旨を出して終了コード 2 にします。
add の --purpose は ${PURPOSES.join("・")} のどれかで、無ければ種類から決めます。回覧になった行は retired で作ります。
review は current の行のうち、未分類と回覧の全部と、作って ${REVIEW_AFTER_DAYS.判断} 日を超えた判断と、${REVIEW_AFTER_DAYS.解説} 日を超えた解説と見本品を挙げます。`;

function context(args) {
  const { projects, unknownRoots, rootsFile } = resolveProjects({
    projectsFile: args.projects ? resolve(args.projects) : PROJECTS_FILE,
    rootsFile: args.roots ? resolve(args.roots) : defaultRootsFile(),
  });
  const warnings = unknownRoots.map((n) => `${rootsFile} の「${n}」はプロジェクトの一覧にないので読み飛ばしました`);
  if (!existsSync(rootsFile)) warnings.push(`PC ごとの場所の設定 ${rootsFile} がありません（ひな形は automation/project-roots.example.json）`);
  return { projects, warnings, monthlyFolder: monthlyDir() };
}

function readStdin() {
  if (process.stdin.isTTY) throw new UsageError("行の配列を --in か標準入力で渡します");
  return readFileSync(0, "utf8");
}

export function run(argv, io = { out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s) }) {
  const say = (s) => io.out(`${s}\n`);
  const warn = (s) => io.err(`report-index: ${s}\n`);
  let args;
  try {
    args = parseArgs(argv);
    const [cmd, ...rest] = args._;
    if (args.help || !cmd) { say(USAGE); return args.help ? 0 : 2; }
    switch (cmd) {
      case "add": return cmdAdd(args, rest, say, warn);
      case "scan": return cmdScan(args, say, warn);
      case "missing": return cmdMissing(args, say, warn);
      case "seed": return cmdSeed(args, say, warn);
      case "export": return cmdExport(args, say, warn);
      case "check-page": return cmdCheckPage(args, rest, say);
      case "review": return cmdReview(args, say);
      default: throw new UsageError(`知らないコマンドです: ${cmd}`);
    }
  } catch (e) {
    if (e instanceof RowError) { e.problems.forEach((p) => warn(p)); return 1; }
    if (e instanceof UsageError || e instanceof ProjectsConfigError) { warn(e.message); return 2; }
    throw e;
  }
}

function cmdAdd(args, rest, say, warn) {
  if (rest.length !== 1) throw new UsageError("add には HTML のパスを 1 つ渡します");
  if (args.store && args.store !== "file") throw new UsageError(`--store に渡せるのは file だけです: ${args.store}`);
  if (args.kind && !KINDS.includes(args.kind)) throw new UsageError(`--kind は ${KINDS.join("・")} のどれかにします`);
  if (args.tool && !/^[A-Za-z0-9_\-.~:@+]+$/.test(args.tool)) throw new UsageError("--tool の名前は英数字と _ - . ~ : @ + で書きます");
  if (args.purpose !== undefined && !PURPOSES.includes(args.purpose)) throw new UsageError(`--purpose は ${PURPOSES.join("・")} のどれかにします`);
  if (args.purpose && (args.purpose === "道具") !== Boolean(args.tool)) throw new UsageError("--purpose の道具は --tool と組でだけ使います。--tool の行には道具のほかを渡せません");
  const ctx = context(args);
  ctx.warnings.forEach(warn);
  const row = buildRow({ file: rest[0], projects: ctx.projects, monthlyFolder: ctx.monthlyFolder, project: args.project, kind: args.kind, purpose: args.purpose, tool: args.tool, url: args.url, note: args.note });
  if (args.store === "file") {
    const file = args.index ? resolve(args.index) : defaultIndexFile(ctx.projects);
    const rows = readIndexRows(file).filter((r) => r.key !== row.key);
    rows.push(row);
    writeIndex(file, rows);
    warn(`${file} に書きました（${rows.length} 行）`);
  }
  say(JSON.stringify(row));
  return 0;
}

function selectFiles(args, ctx) {
  const r = scanReports({ projects: ctx.projects, monthly: Boolean(args.monthly), monthlyFolder: ctx.monthlyFolder });
  const files = args.untracked ? r.files.filter((f) => f.tracked === false) : r.files;
  return { files, warnings: [...ctx.warnings, ...r.warnings], skipped: r.skipped };
}

// 数だけを読む側にも数えられなかったことが届くよう、標準出力の数のすぐ後ろに書く
function skippedLine(skipped) {
  if (!skipped.length) return "";
  if (skipped.length === 1 && skipped[0].name === MONTHLY_PROJECT) return `月次の置き場は数えていません（${skipped[0].reason}）`;
  return `${skipped.length} 件のプロジェクトは数えていません（${skipped.map((s) => s.name).join("、")}）`;
}

const trackedWord = (t) => (t === true ? "tracked" : t === false ? "untracked" : "unknown");

function cmdScan(args, say, warn) {
  const ctx = context(args);
  const { files, warnings, skipped } = selectFiles(args, ctx);
  warnings.forEach(warn);
  if (args.json) {
    say(JSON.stringify({ count: files.length, skipped, files: files.map(({ project, localPath, date, tracked }) => ({ project, localPath, date, tracked })) }, null, 2));
    return skipped.length ? 2 : 0;
  }
  if (args.count) {
    say(String(files.length));
  } else {
    for (const f of files) say(`${f.project}\t${trackedWord(f.tracked)}\t${f.localPath}`);
    const by = new Map();
    for (const f of files) {
      const c = by.get(f.project) ?? { all: 0, untracked: 0, unknown: 0 };
      c.all++;
      if (f.tracked === false) c.untracked++;
      if (f.tracked === null) c.unknown++;
      by.set(f.project, c);
    }
    for (const [p, c] of by) say(`# ${p}: ${c.all} 本（未追跡 ${c.untracked} 本${c.unknown ? `、git の管理外 ${c.unknown} 本` : ""}）`);
    say(`# 合計: ${files.length} 本`);
  }
  if (skipped.length) say(skippedLine(skipped));
  return skipped.length ? 2 : 0;
}

function cmdMissing(args, say, warn) {
  const ctx = context(args);
  let rows;
  if (args.registered) {
    rows = rowsFromInput(readJsonFile(resolve(args.registered), "一覧の JSON"));
  } else {
    const file = args.index ? resolve(args.index) : defaultIndexFile(ctx.projects);
    if (!existsSync(file)) ctx.warnings.push(`一覧の書き出し ${file} がまだないので、すべての報告書を一覧にないものとして数えます`);
    rows = readIndexRows(file);
  }
  const isRegistered = registeredMatcher(rows);
  const { files, warnings, skipped } = selectFiles(args, ctx);
  warnings.forEach(warn);
  const missing = files.filter((f) => !isRegistered(f));
  if (args.count) say(String(missing.length));
  else {
    for (const f of missing) say(`${f.project}\t${trackedWord(f.tracked)}\t${f.localPath}`);
    say(`# 一覧にない報告書: ${missing.length} 本`);
  }
  if (skipped.length) {
    say(skippedLine(skipped));
    return 2;
  }
  return missing.length ? 1 : 0;
}

function cmdSeed(args, say, warn) {
  for (const f of ["artifacts", "notes", "out"]) if (!args[f]) throw new UsageError(`seed には --${f} が要ります`);
  const artifacts = readJsonFile(resolve(args.artifacts), "Artifact の一覧");
  const notes = readJsonFile(resolve(args.notes), "Note の一覧");
  const legacyMap = args["legacy-map"] ? readJsonFile(resolve(args["legacy-map"]), "旧い URL の読み替え表") : {};
  if (!Array.isArray(artifacts)) throw new UsageError("--artifacts は [{ url, title, updatedAt }] の配列にします");
  if (!Array.isArray(notes)) throw new UsageError("--notes は [{ id, title, content }] の配列にします");
  if (!legacyMap || typeof legacyMap !== "object" || Array.isArray(legacyMap)) throw new UsageError("--legacy-map は { UUID: 新しい URL } の形にします");
  const ctx = context(args);
  const local = scanReports({ projects: ctx.projects });
  const monthly = scanReports({ projects: ctx.projects, monthly: true, monthlyFolder: ctx.monthlyFolder });
  [...ctx.warnings, ...local.warnings, ...monthly.warnings].forEach(warn);
  const result = seedRows({ locals: [...local.files, ...monthly.files], artifacts, notes, legacyMap, projects: ctx.projects });
  const problems = checkRows(result.rows);
  if (problems.length) throw new RowError(problems);
  const out = resolve(args.out);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, formatRowsArray(result.rows));
  if (args.json) {
    say(JSON.stringify({ out, rows: result.rows.length, ...result.summary, duplicateNotes: result.duplicateNotes, unmatchedNotes: result.unmatchedNotes, supersededCandidates: result.supersededCandidates }, null, 2));
    return 0;
  }
  const s = result.summary;
  say(`行を ${result.rows.length} 件作り、${out} に書きました`);
  say(`材料: 手元の HTML ${s.locals} 本 / Artifact ${s.artifacts} 件 / 控えの Note ${s.notes} 件（定型文がなく読み飛ばした Note ${s.skippedNotes} 件）`);
  say(`URL が Artifact の一覧と合った Note の数: ${s.stages.url} 件`);
  say(`ファイルの欄が手元の HTML と合った Note の数: ${s.stages.path + s.stages.pathName} 件（うち、別の clone や worktree のパスをファイル名で合わせた Note の数 ${s.stages.pathName} 件）`);
  say(`題が Artifact の題と完全に一致した HTML の数: ${s.stages.title} 本 / 題を正規化して合った HTML の数: ${s.stages.titleDate} 本（どちらも Artifact の更新日が HTML の日付の ${TITLE_DATE_SLACK_DAYS} 日前から ${TITLE_DATE_WINDOW_DAYS} 日後までのものだけ）`);
  say(`match ごとの行の数: ${Object.entries(s.byMatch).map(([k, v]) => `${k} ${v}`).join(" / ")}`);
  say(`旧い形の URL: 読み替えた ${s.legacy.resolved} 件 / 読み替えられなかった ${s.legacy.unresolved} 件。Artifact の一覧にない URL: ${s.urlNotInList} 件`);
  const many = result.duplicateNotes.filter((d) => d.reason === "many-notes");
  const taken = result.duplicateNotes.filter((d) => d.reason === "used-elsewhere");
  if (many.length) {
    say(`同じ行を指す Note が複数ある行の数: ${many.length} 行（行には先頭の Note を書いた）`);
    for (const d of many) say(`  ${d.key}: ${d.noteIds.join(", ")}`);
  }
  if (taken.length) {
    say(`先に合ったほかの行で使った Note を入れなかった行の数: ${taken.length} 行`);
    for (const d of taken) say(`  ${d.key}: ${d.noteIds.join(", ")}`);
  }
  if (result.unmatchedNotes.length) {
    say(`どの行とも合わなかった Note: ${result.unmatchedNotes.length} 件`);
    for (const n of result.unmatchedNotes) say(`  ${n.id} ${n.title} ${n.url}${n.path ? ` ${n.path}` : ""}`);
  }
  say(`置き換え済みの候補（同じ題の版違い）: ${result.supersededCandidates.length} 組。状態は題と日付を見て人が決めます`);
  for (const c of result.supersededCandidates) {
    say(`  ${c.title}`);
    for (const r of c.rows) say(`    ${r.date} ${r.key}${r.artifactUrl ? ` ${r.artifactUrl}` : ""}`);
  }
  return 0;
}

function cmdExport(args, say, warn) {
  const text = args.in ? readFileSync(resolve(args.in), "utf8") : readStdin();
  let parsed;
  try {
    parsed = JSON.parse(text.replace(/^﻿/, ""));
  } catch (e) {
    throw new UsageError(`入力が JSON として読めません（${e.message}）`);
  }
  const rows = rowsFromInput(parsed);
  // 空の入力で書き出しを空にすると、一覧の写しが黙って消えるので、明示したときだけ許す
  if (!rows.length && !args["allow-empty"]) {
    warn("入力の行が 0 件なので書きませんでした。空の一覧を書くときは --allow-empty を付けます");
    return 1;
  }
  const file = args.index ? resolve(args.index) : defaultIndexFile(context(args).projects);
  writeIndex(file, rows);
  say(`${file} に ${rows.length} 行を書きました`);
  return 0;
}

function cmdCheckPage(args, rest, say) {
  if (rest.length !== 1) throw new UsageError("check-page には HTML のパスを 1 つ渡します");
  const file = resolve(rest[0]);
  if (!existsSync(file)) throw new UsageError(`HTML がありません: ${file}`);
  const results = checkPage(readFileSync(file, "utf8"));
  if (args.json) say(JSON.stringify({ file, ok: results.every((r) => r.ok), results }, null, 2));
  else {
    for (const r of results) say(`${r.ok ? "PASS" : "FAIL"}  ${r.label}`);
    say(results.every((r) => r.ok) ? "4 つの条件をすべて満たしています" : `満たしていない条件が ${results.filter((r) => !r.ok).length} つあります`);
  }
  return results.every((r) => r.ok) ? 0 : 1;
}

function cmdReview(args, say) {
  if (args.now !== undefined && !validDate(args.now)) throw new UsageError(`--now は YYYY-MM-DD の実在する日付で渡します: ${args.now}`);
  const file = args.index ? resolve(args.index) : defaultIndexFile(context(args).projects);
  if (!existsSync(file)) throw new UsageError(`一覧の書き出し ${file} がありません`);
  const rows = reviewRows(readIndexRows(file), args.now ?? localDate(new Date()));
  if (args.json) {
    say(JSON.stringify(rows, null, 2));
    return 0;
  }
  for (const r of rows) say(`${r.date}\t${r.project}\t${r.purpose}\t${r.ageDays} 日（目安${r.limitDays === null ? "なし" : ` ${r.limitDays} 日`}）\t${r.title}\t${r.key}`);
  const by = PURPOSES.map((p) => [p, rows.filter((r) => r.purpose === p).length]).filter(([, n]) => n);
  say(`# 外す候補を見直す行: ${rows.length} 件${by.length ? `（${by.map(([p, n]) => `${p} ${n}`).join("・")}）` : ""}`);
  return 0;
}

// ~/.claude/skills はリンクなので、リンク越しに起動すると process.argv[1] はリンクのパス、import.meta.url は実パスになる。両方を実パスにして比べる
function invokedDirectly() {
  const arg = process.argv[1];
  if (!arg) return false;
  try {
    return realpathSync(arg) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return import.meta.url === pathToFileURL(arg).href;
  }
}

if (invokedDirectly()) {
  process.exitCode = run(process.argv.slice(2));
}
