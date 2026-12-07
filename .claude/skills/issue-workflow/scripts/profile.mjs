#!/usr/bin/env node
// プロジェクトの .claude/issue-workflow.md にある「## 設定値」の JSON を読み、既定値を当てて返す。
// issue-workflow・merge-round・hook が同じ読み方をするための部品で、項目の説明の元は references/profile-template.md。
//
//   node profile.mjs [<プロジェクトのフォルダ>]   設定を読み、パスの項目を絶対パスにした結果を JSON で出す
//   終了コード: 1 は errors がある（ファイルや無いフォルダを渡したときも含む）、ほかは 0。
//               フォルダに設定ファイルが無いときも 0 で、warnings に理由を入れて既定値を出す。
//               code-plan-editor・task-tracker・worktree-policy が、設定の無いプロジェクトで既定値を読むのに使うため
//
// 設定ファイルが無いことは異常ではない（hook は何もせず通す）ので、例外にせず found: false で返す。
// ただしフォルダでないものを渡されたときは errors に理由を入れる。設定ファイルそのものを渡すと、
// 既定値だけが返って設定を読んだように見えるためである。
// merge の方式とリポジトリ名には既定値を置かない。推測で別のリポジトリや別の方式に merge しないためである。
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, resolve, win32 } from "node:path";
import { fileURLToPath } from "node:url";

export const PROFILE_FILE = ".claude/issue-workflow.md";
const SECTION = "設定値";

export const MERGE_METHODS = ["squash", "rebase", "merge"];

// 項目名と説明。type は readProfile が形を確かめるときに使う
export const PROFILE_KEYS = {
  repo: { type: "string", description: "GitHub のリポジトリ（owner/name）。既定値は無く、merge-round は無ければ止まる" },
  mainCheckout: { type: "path", description: "main ブランチを開いておく checkout。絶対パスか、リポジトリからの相対パス" },
  worktreeRoot: { type: "path", description: "担当ごとの作業場所と一時の worktree を作るフォルダ。絶対パスか、リポジトリからの相対パス" },
  worktreeName: { type: "string", description: "issue-workflow が作る worktree のフォルダ名の形" },
  branchPattern: { type: "string", description: "issue-workflow が作るブランチ名の形" },
  maxImplementers: { type: "number", description: "同時に動かす実装役の数（台本が 3 に下げる）" },
  maxVerifiers: { type: "number", description: "同時に回す全体確認の数（上限 2）" },
  maxIssuesPerRun: { type: "number", description: "1 回の実行で扱う Issue の数" },
  minFreeGb: { type: "number", description: "エージェントを起動してよい空きメモリの下限（GB）" },
  verifyHeadroomGb: { type: "number", description: "2 本目の全体確認に要る、minFreeGb への上乗せ（GB）" },
  runtimeHeadroomGb: { type: "number", description: "画面の確認に要る、minFreeGb への上乗せ（GB）" },
  baselineFailures: { type: "enum", values: ["block", "allow"], description: "origin/main がすでに赤いときの扱い" },
  mergePolicy: { type: "string", description: "merge をだれがいつ行うかの説明の文（人とメインのチャットが読む）" },
  mergeMethod: { type: "enum", values: MERGE_METHODS, description: "merge の方式（選べる値は MERGE_METHODS）。既定値は無く、merge-round は無ければ止まる" },
  ciCommand: { type: "string", description: "merge の前に手元で回す確認のコマンド。無ければ GitHub の確認結果を見る" },
  ciWorkflow: { type: "string", description: "main の確認結果を見る GitHub Actions のワークフローのファイル名。無ければ main の確認結果を見ず、確認の付かない PR も通す" },
  recordBranchPattern: { type: "regex", description: "記録だけを運ぶブランチの名前の正規表現。名前つきの組 workspace があれば、その部分を担当の作業場所の名前として読む" },
  harnessOnlyPaths: { type: "globs", description: "Issue なしで merge してよい変更のファイルの形。! で始まる形は除く" },
  migrationPaths: { type: "globs", description: "データベースの構造を変えるファイルの形。触る PR は merge-round が見送る" },
  mechanicalFiles: { type: "globs", description: "メインのチャットが自分で衝突を直してよいファイルの形" },
  approvalPaths: { type: "globs", description: "merge の前にこうだいさんの承認が要る変更のファイルの形。merge を止める hook が、核の既定の形と migrationPaths に足して読む" },
  areaWorkspaces: { type: "map", description: "Issue のラベルから担当の作業場所の名前を引く表。* はラベルの残りの部分に置き換わる" },
  workspaceMapPath: { type: "path", description: "担当ごとの作業場所と触るファイルの対応表の場所" },
  issueCreation: { type: "enum", values: ["any", "main-only"], description: "Issue をだれが起票するか。main-only ならメインのチャットだけ" },
  plansDir: { type: "path", description: "計画書のフォルダ" },
  plansArchiveDir: { type: "path", description: "終えた計画書のフォルダ" },
  trackerDir: { type: "path", description: "作業の記録（MEMORY.md と HISTORY.md）のフォルダ" },
  decisionsDir: { type: "path", description: "決定の記録のフォルダ" },
};

export const PATH_KEYS = Object.keys(PROFILE_KEYS).filter((k) => PROFILE_KEYS[k].type === "path");

// フォルダ名の既定値は claude/docs/document-map.md の「プロジェクトの置き場の標準」に合わせる
export const PROFILE_DEFAULTS = Object.freeze({
  worktreeName: "wf-{{n}}",
  branchPattern: "claude/{{slug}}-{{n}}",
  maxImplementers: 3,
  maxVerifiers: 2,
  maxIssuesPerRun: 8,
  minFreeGb: 6,
  verifyHeadroomGb: 4,
  runtimeHeadroomGb: 2,
  baselineFailures: "block",
  ciCommand: null,
  ciWorkflow: null,
  recordBranchPattern: "^chore/tracker-(?:(?<workspace>.+?)-\\d{8})?",
  harnessOnlyPaths: Object.freeze([]),
  migrationPaths: Object.freeze([]),
  mechanicalFiles: Object.freeze(["**/*.md", "**/package-lock.json", "**/yarn.lock", "**/pnpm-lock.yaml"]),
  approvalPaths: Object.freeze([]),
  areaWorkspaces: Object.freeze({}),
  workspaceMapPath: null,
  issueCreation: "any",
  plansDir: ".claude/docs/vision/plans",
  plansArchiveDir: ".claude/archive",
  trackerDir: ".claude",
  decisionsDir: ".claude/decisions",
});

export class ProfileError extends Error {
  constructor(message, { missing = [], path = null } = {}) {
    super(message);
    this.name = "ProfileError";
    this.missing = missing;
    this.path = path;
  }
}

const toSlash = (p) => p.replace(/\\/g, "/");

// 「## 設定値」の見出しの後、次の「## 」までにある最初の ```json の中身。見つからなければ理由を返す
export function extractSettings(text) {
  const lines = String(text).split(/\r?\n/);
  const start = lines.findIndex((l) => l.trim() === `## ${SECTION}`);
  if (start < 0) return { error: `「## ${SECTION}」の見出しが無い` };
  let body = null;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##\s/.test(lines[i])) break;
    if (body === null && /^\s*```json\s*$/i.test(lines[i])) body = [];
    else if (body !== null && /^\s*```\s*$/.test(lines[i])) return { json: body.join("\n") };
    else if (body !== null) body.push(lines[i]);
  }
  return { error: `「## ${SECTION}」の節に \`\`\`json のコードブロックが無いか、閉じていない` };
}

// Only these keys mean "not set" when null. Any other null would replace a default array or string and break the
// scripts that read it (for example migrationPaths: null made merge-round throw a TypeError).
export const NULLABLE_KEYS = Object.freeze(["ciCommand", "ciWorkflow", "workspaceMapPath"]);

function checkType(key, value) {
  const spec = PROFILE_KEYS[key];
  if (!spec || value === undefined) return null;
  if (value === null) return NULLABLE_KEYS.includes(key) ? null : "null にせず、使わないなら項目ごと消す";
  const isStrings = Array.isArray(value) && value.every((v) => typeof v === "string");
  switch (spec.type) {
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? null : "数で書く";
    case "string":
    case "path":
      return typeof value === "string" ? null : "文字列で書く";
    case "enum":
      return spec.values.includes(value) ? null : `${spec.values.join("・")} のどれかにする`;
    case "regex":
      if (typeof value !== "string") return "正規表現の文字列で書く";
      try {
        new RegExp(value);
        return null;
      } catch (e) {
        return `正規表現として読めない（${e.message}）`;
      }
    case "globs":
      return isStrings ? null : "文字列の配列で書く";
    case "map":
      return value && typeof value === "object" && !Array.isArray(value) && Object.values(value).every((v) => typeof v === "string")
        ? null
        : "ラベルから名前への表（値が文字列のオブジェクト）で書く";
    default:
      return null;
  }
}

// 引数がリポジトリのフォルダでなければ、その理由を返す
function notAFolder(projectRoot) {
  const abs = toSlash(resolve(projectRoot));
  let stat;
  try {
    stat = statSync(abs);
  } catch {
    return `${abs} が無い。リポジトリのフォルダを渡す`;
  }
  if (stat.isDirectory()) return null;
  const hint = abs.toLowerCase().endsWith(PROFILE_FILE.toLowerCase()) ? "設定ファイルそのものではなく、それを持つ" : "";
  return `${abs} はファイルなので、設定を探せない。${hint}リポジトリのフォルダを渡す`;
}

// 戻り値: { found, path, values, errors, warnings }。values は既定値を当てた結果で、設定ファイルに無い項目も既定値で埋める。
// warnings は知らない項目名（書き間違いかもしれない）の一覧
export function readProfile(projectRoot) {
  const path = toSlash(resolve(projectRoot, PROFILE_FILE));
  const values = { ...PROFILE_DEFAULTS };
  const rootError = notAFolder(projectRoot);
  if (rootError) return { found: false, path, values, errors: [rootError], warnings: [] };
  if (!existsSync(path)) return { found: false, path, values, errors: [], warnings: [] };
  const errors = [];
  const warnings = [];
  const section = extractSettings(readFileSync(path, "utf8"));
  if (section.error) return { found: true, path, values, errors: [section.error], warnings };
  let raw;
  try {
    raw = JSON.parse(section.json);
  } catch (e) {
    return { found: true, path, values, errors: [`「## ${SECTION}」の JSON が読めない（${e.message}）`], warnings };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    return { found: true, path, values, errors: [`「## ${SECTION}」の JSON は { } のオブジェクトで書く`], warnings };
  for (const [key, value] of Object.entries(raw)) {
    if (!Object.hasOwn(PROFILE_KEYS, key)) {
      // kept in values so a project's own scripts can still read it, but named so a typo does not go unnoticed
      warnings.push(`${key} は知らない項目です（書き間違いなら直す。核のスクリプトは読まない）`);
      // these names would change what every object inherits instead of adding a value
      if (!["__proto__", "constructor", "prototype"].includes(key)) values[key] = value;
      continue;
    }
    const bad = checkType(key, value);
    if (bad) errors.push(`${key} の値が正しくない（${bad}）`);
    else values[key] = value;
  }
  return { found: true, path, values, errors, warnings };
}

const isBlank = (v) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");

// 足りない項目があれば ProfileError を投げる。通ったら values を返す
export function requireKeys(profile, keys) {
  const values = profile?.values ?? {};
  const where = profile?.path ?? PROFILE_FILE;
  if (profile && profile.found === false)
    throw new ProfileError(
      `設定ファイル ${where} が無いので、${keys.join("・")} を読めない。issue-workflow の references/profile-template.md から作る`,
      { missing: [...keys], path: where },
    );
  const missing = keys.filter((k) => isBlank(values[k]));
  if (missing.length)
    throw new ProfileError(
      `${where} の「## ${SECTION}」に ${missing.join("・")} が無い。推測しないので止まる。issue-workflow の references/profile-template.md の説明を見て足す`,
      { missing, path: where },
    );
  return values;
}

// 絶対パスはそのまま、相対パスは projectRoot から決める。~/ はホームのフォルダ。値が無ければ null。区切りは / にそろえる
export function resolveProfilePath(profile, key, projectRoot) {
  const value = profile?.values ? profile.values[key] : profile?.[key];
  if (isBlank(value)) return null;
  const text = String(value);
  if (/^~[\\/]/.test(text)) return toSlash(resolve(homedir(), text.slice(2)));
  // Windows のドライブ文字の形は、どの OS で読んでも絶対パスとみなす（設定ファイルは PC をまたいで共有されるため）
  if (isAbsolute(text) || win32.isAbsolute(text)) return toSlash(process.platform === "win32" ? resolve(text) : text);
  return toSlash(resolve(projectRoot, text));
}

// --------- glob の形（harnessOnlyPaths などで使う） ---------
// ** は / をまたぐ任意の文字、* は / を除く任意の文字、? は 1 文字。**/ は 0 個以上のフォルダ
export function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      if (glob[i + 2] === "/") {
        re += "(?:.*/)?";
        i += 2;
      } else {
        re += ".*";
        i += 1;
      }
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

// file が形のどれかに当たるか。! で始まる形に当たるファイルは除く
export function matchesGlobs(file, globs) {
  const f = toSlash(file);
  let hit = false;
  for (const g of globs ?? []) {
    if (g.startsWith("!")) {
      if (globToRegExp(g.slice(1)).test(f)) return false;
    } else if (globToRegExp(g).test(f)) hit = true;
  }
  return hit;
}

// --------- 直接起動したとき ---------
// ~/.claude/skills はリンクなので、リンク越しに起動すると process.argv[1] はリンクのパス、import.meta.url は実パスになる。両方を実パスにして比べる
const invokedDirectly = (() => {
  const arg = process.argv[1];
  if (!arg) return false;
  try {
    return realpathSync(arg).toLowerCase() === realpathSync(fileURLToPath(import.meta.url)).toLowerCase();
  } catch {
    return resolve(fileURLToPath(import.meta.url)).toLowerCase() === resolve(arg).toLowerCase();
  }
})();
if (invokedDirectly) {
  const root = resolve(process.argv[2] ?? process.cwd());
  const profile = readProfile(root);
  const values = { ...profile.values };
  for (const k of PATH_KEYS) values[k] = resolveProfilePath(profile, k, root);
  // 部品の戻り値には入れない。merge-round の status などが「無い」を別に表示しているので、二重に出さないため
  const missing = !profile.found && !profile.errors.length;
  const warnings = missing ? [...profile.warnings, `設定ファイル ${profile.path} が無いので、既定値だけを出した`] : profile.warnings;
  process.stdout.write(`${JSON.stringify({ ...profile, values, warnings }, null, 2)}\n`);
  process.exitCode = profile.errors.length ? 1 : 0;
}
