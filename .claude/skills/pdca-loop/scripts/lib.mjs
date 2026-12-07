// lib.mjs — pdca-loop の純粋な関数（ファイル・git・gh・OS には触れない）。
// pdca-loop.mjs が読み集めた材料をここで判定する。test/pdca-loop.test.mjs が直接 import する。

import { join } from "node:path";

/** 進行役の置き場の候補（--harness・PDCA_HARNESS_DIR・~/.claude/pdca-loop.json の次に探す）。 */
export function harnessDefaults(home) {
  return [join(home, "dev", "pdca-harness"), join(home, "orca", "pdca-harness")].map((p) => p.replace(/\\/g, "/"));
}
export const DEFAULT_FROM = "既定の候補";

/** 進行役が各リポジトリに作るラベルの頭。プロジェクトの既存ラベルとぶつからないかを見る。 */
export const HARNESS_LABEL_PREFIXES = ["pdca:", "state:", "size:", "goal:"];

/** 拾い上げの入口のラベル。こうだいさんかメインのチャットだけが付ける約束（references/intake-contract.md）。 */
export const INTAKE_LABEL = "pdca:auto";

/** 拾い上げから機械で外すラベル。goal.json の intake.excludeLabels の既定値と同じもの。 */
export const EXCLUDE_LABEL_NAMES = [
  "type:human", "status:frozen", "status:monitoring", "question",
  "needs-human", "state:needs-human", "pdca:needs-human", "area:art", "area:schema",
];

/** 定時のタスクの説明に入れる印。この印のないタスクは上書きも削除もしない。 */
export const TASK_MARKER = "[pdca-loop]";

/** notes.md のひな形の印。この印が残っている目標は、定時の起動に進めない。 */
export const NOTES_TEMPLATE_MARKER = "<!-- pdca-loop: ひな形のまま -->";

/** 進行役の能力の申告（config/capabilities.json）で、リモートの比較が満たすべき値。 */
export const REMOTE_SCOPE_OK = "owned-with-default-guard";

const BOM = /^﻿/;
/** BOM を外して JSON を読む。読めなければ例外。 */
export function parseJson(text) {
  return JSON.parse(String(text).replace(BOM, ""));
}

// ---------------------------------------------------------------- 進行役の置き場

/**
 * 進行役の置き場を 1 つに決める。
 * cands: 優先順の [{ dir, from, exists, hasState }]。from が DEFAULT_FROM 以外なら、人が明示した候補。
 * 明示の指定先が無いとき・台帳のある置き場が 2 つあるとき・台帳の無い置き場を選んでほかに台帳があるときは、決めずに止める。
 */
export function pickHarness(cands) {
  const explicit = cands.filter((c) => c.from !== DEFAULT_FROM);
  const first = explicit[0];
  if (first && !first.exists) {
    return { dir: null, problem: `${first.from} が指す ${first.dir} に進行役（src/orchestrator.ts）がありません。場所を直すか、指定を外してください。`, others: [], notes: [] };
  }
  const notes = explicit.slice(1).filter((c) => !c.exists).map((c) => `${c.from} が指す ${c.dir} は見つかりませんでした。`);
  const seen = new Set();
  const uniq = [];
  for (const c of cands) {
    const key = normDir(c.dir);
    if (!c.exists || seen.has(key)) continue;
    seen.add(key);
    uniq.push(c);
  }
  const live = uniq.filter((c) => c.hasState);
  if (live.length > 1) {
    return {
      dir: null,
      problem: `台帳を持つ進行役が ${live.length} か所にあります（${live.map((c) => c.dir).join("、")}）。ロックと台帳が別々なので、2 つの進行役が同じリポジトリを回せてしまいます。使わないほうの ledger/ を片付けてください。`,
      others: [], notes,
    };
  }
  const chosen = (first && uniq.find((c) => normDir(c.dir) === normDir(first.dir))) ?? live[0] ?? uniq[0] ?? null;
  if (!chosen) return { dir: null, problem: "pdca-harness が見つかりません。--harness か環境変数 PDCA_HARNESS_DIR で場所を教えてください。", others: [], notes };
  const otherLive = uniq.filter((c) => c !== chosen && c.hasState);
  if (!chosen.hasState && otherLive.length) {
    return { dir: null, problem: `選んだ ${chosen.dir} には台帳（ledger/state.json）がなく、${otherLive[0].dir} に台帳があります。run を回している置き場を指定してください。`, others: [], notes };
  }
  return {
    dir: chosen.dir, from: chosen.from, hasState: chosen.hasState, problem: null, notes,
    others: uniq.filter((c) => c !== chosen).map((c) => ({ dir: c.dir, hasState: c.hasState })),
  };
}

function normDir(p) {
  return String(p).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

// ---------------------------------------------------------------- npm scripts

/**
 * 実装役が「プロジェクトのふつうの手順」として動かすと、作業フォルダの外や本番に届くコマンドの形。
 * ガードフックは npm run の中身を見ない（guard-hook.mjs の冒頭の「届かないもの」）ので、ここで洗い出す。
 * 並べる形は漏れが残る。拾い上げ型の目標は、判定に使う scripts だけを許す形（allowScripts）を主にする。
 */
const RISKY_RULES = [
  { re: /\bwrangler\b/i, why: "Cloudflare に配ります（wrangler）。" },
  { re: /\bsupabase\b[^&|;\n]*\b(db\s+(push|reset)|link|functions\s+deploy|migration\s+up)\b/i, why: "Supabase に当てます。" },
  { re: /\bdb[-:\s]?push\b/i, why: "DB に migration を当てます。" },
  { re: /\bprisma\s+migrate\s+deploy\b|\bdrizzle-kit\s+push\b/i, why: "DB に migration を当てます。" },
  { re: /\bpsql\b|\bpg_dump\b|SUPABASE_DB_URL|DATABASE_URL/, why: "DB に直接つなぎます。" },
  { re: /\b(npm|pnpm|yarn)\s+publish\b/i, why: "パッケージを公開します。" },
  { re: /\bgit\s+push\b/i, why: "git push を含みます。" },
  { re: /\bgh\s+(release|pr|issue|api|repo)\b/i, why: "GitHub に書き込みます（gh）。" },
  { re: /\b(vercel|netlify)\b|\bfirebase\s+deploy\b|\baws\s+s3\b/i, why: "ホスティングやクラウドに配ります。" },
  { re: /electron-builder[^&|;\n]*--publish|\bpublish\s+always\b/i, why: "配布物を公開します。" },
  { re: /\b(curl|wget|Invoke-WebRequest|iwr|Invoke-RestMethod)\b/i, why: "ネットワークに送ります。" },
  { re: /(^|[\s"'=])[A-Za-z]:[\\/]/, why: "作業フォルダの外の絶対パスを指します。" },
  { re: /(^|[\s"'=])(~|\$HOME|%USERPROFILE%|\$env:USERPROFILE)[\\/]/i, why: "ホームフォルダの下を指します。" },
  { re: /\.\.[\\/]\.\.[\\/]/, why: "リポジトリの外へ出る相対パスを指します。" },
];

/** スクリプトの名前だけで本番に届くと読めるもの（中身が別ファイルでも拾う）。 */
const RISKY_NAME_RE = /(^|:)(pre|post)?(deploy|release|publish)(:|$)|(^|:)db:(push|reset)$|(^|:)sync(:|$)|:sync$/i;

/** npm ci / npm install のたびに動くスクリプト。 */
const LIFECYCLE = new Set(["preinstall", "install", "postinstall", "prepare", "prepublish", "preprepare", "postprepare"]);

/** コメント行を落とした中身（js の行コメントとブロックコメント、sh と ps1 の #）。 */
export function stripComments(src, kind) {
  let s = String(src);
  if (kind === "js") s = s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
  else s = s.split(/\r?\n/).filter((l) => !/^\s*#/.test(l)).join("\n");
  return s;
}

/** スクリプトが動かすファイル（node・tsx・bash・sh・pwsh -File）。cross-env や env の前置きは読み飛ばす。 */
export function scriptFileTargets(cmd) {
  const out = [];
  for (const part of String(cmd).split(/&&|\|\||;/)) {
    const words = part.trim().split(/\s+/).filter(Boolean);
    while (words.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0]) || /^(cross-env|env)$/.test(words[0]))) words.shift();
    const [prog, ...rest] = words;
    if (!prog) continue;
    const file = (exts) => rest.find((w) => !w.startsWith("-") && exts.test(w.replace(/^["']|["']$/g, "")))?.replace(/^["']|["']$/g, "").replace(/\\/g, "/");
    if (/^(node|tsx|ts-node)$/.test(prog)) { const f = file(/\.(mjs|cjs|js|ts|mts|cts)$/); if (f) out.push({ kind: "js", rel: f }); }
    else if (/^(bash|sh)$/.test(prog)) { const f = file(/\.(sh|bash)$/); if (f) out.push({ kind: "sh", rel: f }); }
    else if (/^(pwsh|powershell)(\.exe)?$/i.test(prog)) { const k = rest.findIndex((w) => /^-file$/i.test(w)); if (k >= 0 && rest[k + 1]) out.push({ kind: "ps1", rel: rest[k + 1].replace(/\\/g, "/") }); } // project-name-ok: コマンドの中の .ps1 を見分けるだけで、PowerShell は起動しない
  }
  return out;
}

/** 後方互換: 先頭の node のファイル。 */
export function nodeScriptTarget(cmd) {
  return scriptFileTargets(cmd).find((t) => t.kind === "js")?.rel ?? null;
}

/** ソースの中の相対の import / require 先（1 段ぶん）。 */
export function relativeImports(src) {
  const out = new Set();
  const re = /(?:import\s[^'"]*?from\s*|import\s*\(\s*|require\s*\(\s*|import\s+)["'](\.{1,2}\/[^"']+)["']/g;
  let m;
  while ((m = re.exec(src))) out.add(m[1]);
  return [...out];
}

/** ソースの中に、作業フォルダの外を指す書き方があるか（コメントは見ない）。 */
export function outsidePathsInSource(src, kind = "js") {
  const s = stripComments(src, kind);
  const hits = [];
  const re = /["'`]([A-Za-z]:[\\/][^"'`\r\n]{2,120})["'`]/g;
  let m;
  while ((m = re.exec(s))) hits.push(m[1]);
  if (/\bos\.homedir\(\)|process\.env\.(USERPROFILE|HOME|APPDATA|LOCALAPPDATA)\b/.test(s)) hits.push("ホームか AppData の下");
  return [...new Set(hits)].slice(0, 5);
}

/** a/b/c.mjs から ./d.mjs や ../e.mjs を解いた相対パス。 */
export function joinRel(fromFile, imp) {
  const base = fromFile.split("/").slice(0, -1);
  for (const seg of imp.split("/")) {
    if (seg === "." || seg === "") continue;
    if (seg === "..") base.pop();
    else base.push(seg);
  }
  return base.join("/");
}

/**
 * 危ない npm scripts を並べる。
 * pkgs: [{ file, scripts: {name: cmd}, resolveSource?: (relPathFromPkgDir) => string | null }]
 * resolveSource を渡すと、スクリプトが動かすファイルの中身（js は相対 import の 2 段先まで）も読む。
 * level: "high" は中身で危ないと分かったもの、"check" は名前や自動で動くことだけが理由のもの。
 */
export function riskyScripts(pkgs) {
  const out = [];
  for (const p of pkgs) {
    const found = new Map();
    const scripts = Object.entries(p.scripts ?? {}).filter(([name, cmd]) => !name.startsWith("_") && !name.startsWith("//") && typeof cmd === "string");
    for (const [name, cmd] of scripts) {
      const strong = [];
      for (const r of RISKY_RULES) if (r.re.test(cmd)) strong.push(r.why);
      const weak = [];
      for (const t of scriptFileTargets(cmd)) {
        if (!p.resolveSource) continue;
        if (t.kind === "js") {
          const seen = new Set();
          const queue = [{ rel: t.rel, depth: 0 }];
          while (queue.length) {
            const { rel, depth } = queue.shift();
            if (seen.has(rel)) continue;
            seen.add(rel);
            const src = p.resolveSource(rel);
            if (src == null) continue;
            const hits = outsidePathsInSource(src, "js");
            if (hits.length) strong.push(`${rel} が外を指します（${hits.join("、")}）。`);
            const body = stripComments(src, "js");
            for (const r of RISKY_RULES.slice(0, 11)) if (r.re.test(body)) strong.push(`${rel} の中身: ${r.why}`);
            if (depth < 2) for (const imp of relativeImports(src)) queue.push({ rel: joinRel(rel, imp), depth: depth + 1 });
          }
        } else {
          const src = p.resolveSource(t.rel);
          if (src == null) { weak.push(`${t.rel} の中身を読めませんでした。`); continue; }
          const body = stripComments(src, t.kind);
          for (const r of RISKY_RULES) if (r.re.test(body)) strong.push(`${t.rel} の中身: ${r.why}`);
        }
      }
      if (RISKY_NAME_RE.test(name)) weak.push("名前が配布・同期を表します（名前だけの判定です）。");
      if (LIFECYCLE.has(name)) weak.push("npm ci / install のたびに自動で動きます。");
      const reasons = strong.length ? [...new Set(strong)] : [...new Set(weak)];
      if (reasons.length) found.set(name, { file: p.file, name, cmd, level: strong.length ? "high" : "check", reasons });
    }
    // 危ない scripts を npm run で呼ぶ scripts も危ない（1 段ずつ広げる）
    let grew = true;
    while (grew) {
      grew = false;
      for (const [name, cmd] of scripts) {
        if (found.get(name)?.level === "high") continue;
        for (const m of String(cmd).matchAll(/\bnpm\s+run(?:-script)?\s+([\w:.-]+)/g)) {
          const callee = found.get(m[1]);
          if (callee?.level === "high") {
            found.set(name, { file: p.file, name, cmd, level: "high", reasons: [`危ない ${m[1]} を呼びます。`] });
            grew = true;
            break;
          }
        }
      }
    }
    out.push(...found.values());
  }
  return out;
}

// ---------------------------------------------------------------- 外部サービスと秘密の形

/** 依存と追跡ファイルから、使っている外部サービスを読む。 */
export function detectServices(pkgs, trackedFiles) {
  const deps = new Set();
  for (const p of pkgs) for (const k of Object.keys({ ...(p.dependencies ?? {}), ...(p.devDependencies ?? {}) })) deps.add(k);
  const files = trackedFiles.map((f) => f.toLowerCase());
  const has = (pred) => files.some(pred);
  const s = [];
  if ([...deps].some((d) => d.startsWith("@supabase/")) || has((f) => f.startsWith("supabase/"))) s.push("supabase");
  if (deps.has("wrangler") || has((f) => /(^|\/)wrangler\.(toml|json|jsonc)$/.test(f))) s.push("cloudflare");
  if ([...deps].some((d) => d === "firebase" || d.startsWith("@firebase/"))) s.push("firebase");
  if (deps.has("stripe") || deps.has("@stripe/stripe-js")) s.push("stripe");
  if ([...deps].some((d) => d.startsWith("@aws-sdk/") || d === "aws-sdk")) s.push("aws");
  return s;
}

/**
 * サービスごとの秘密の形の見本。実在しない値を実行時に組み立てる（ファイルに秘密の形の文字列を残さないため）。
 * 進行役の maskSecrets() に通して、伏せられなければ「走査が知らない形」と判定する。
 * Supabase の anon の JWT は公開してよい値なので、見本は service_role の JWT だけにする。
 */
export function secretSamples(services) {
  // 1 文字の繰り返しは「仮の値」として除く走査に見逃されるので、種を固定した擬似乱数で文字を作る
  let seed = 0x2f6b1a3d;
  const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 0x100000000);
  const x = (n, chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789") => Array.from({ length: n }, () => chars[Math.floor(rnd() * chars.length)]).join("");
  const hex = (n) => x(n, "0123456789abcdef");
  const upper = (n) => x(n, "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789");
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const samples = [];
  if (services.includes("supabase")) {
    const jwt = [b64({ alg: "HS256", typ: "JWT" }), b64({ iss: "supabase", role: "service_role", ref: x(20, "abcdefghijklmnopqrstuvwxyz") }), x(43)].join(".");
    samples.push({ service: "supabase", kind: "Supabase の service_role の JWT", value: jwt });
    samples.push({ service: "supabase", kind: "パスワードを含む Postgres の接続文字列", value: ["postgres", "ql://postgres:", x(16), "@db.", x(20, "abcdefghijklmnopqrstuvwxyz"), ".supabase.co:5432/postgres"].join("") });
    samples.push({ service: "supabase", kind: "Supabase の個人トークン", value: ["sb", "p_", hex(40)].join("") });
  }
  if (services.includes("cloudflare")) {
    samples.push({ service: "cloudflare", kind: "Cloudflare の API トークンの代入（接頭辞のない 40 文字）", value: ["CLOUDFLARE_API_TOKEN=", x(40)].join("") });
  }
  if (services.includes("firebase")) samples.push({ service: "firebase", kind: "Google の API キー", value: ["AI", "za", x(35)].join("") });
  if (services.includes("stripe")) samples.push({ service: "stripe", kind: "Stripe の本番キー", value: ["sk_", "live_", x(24)].join("") });
  if (services.includes("aws")) samples.push({ service: "aws", kind: "AWS のアクセスキー", value: ["AK", "IA", upper(16)].join("") });
  return samples;
}

// ---------------------------------------------------------------- Issue の足切り

const SECTION_IGNORE = /証跡|再現|症状|原因|背景|経緯|現状|参考|メモ|ログ|調査/;
const SECTION_DOD = /dod|definition of done|完了|受け入れ|acceptance|gate|確認|検証/i;
const SECTION_WRITE = /scope|触る|変更|対象|やること|実装|ファイル|作業|手順|todo/i;
const HUMAN_EYE = /実機|実ブラウザ|目視|手触り|👀|Unity Editor|エディタで確認|PlayMode|プレイして/;

/** 本文を見出しで節に分け、節の種類を付ける。見出しがなければ全体を 1 つの節にする。 */
export function issueSections(body) {
  const lines = String(body ?? "").split(/\r?\n/);
  const sections = [];
  let cur = { title: "", kind: "other", lines: [] };
  for (const line of lines) {
    const h = /^#{1,6}\s+(.+?)\s*$/.exec(line) ?? /^\*\*(.+?)\*\*\s*[:：]?\s*$/.exec(line);
    if (h) {
      if (cur.lines.length || cur.title) sections.push(cur);
      const t = h[1];
      cur = { title: t, kind: SECTION_IGNORE.test(t) ? "ignore" : SECTION_DOD.test(t) ? "dod" : SECTION_WRITE.test(t) ? "write" : "other", lines: [] };
    } else cur.lines.push(line);
  }
  sections.push(cur);
  const anyHeading = sections.some((s) => s.title);
  if (!anyHeading) sections[0].kind = "any";
  return sections;
}

// 依存の行の語。コロンか行末が続くときだけ読む（依存関係: のように語が続くものと、文の途中の語は読まない）。
const DEP_KEY = "(?:依存する作業|依存|parent)";
const DEP_ONE_LINE = new RegExp(`^(?:-\\s+|#{1,6}\\s+)?(?:\\*\\*${DEP_KEY}\\*\\*\\s*[:：]|\\*\\*${DEP_KEY}\\s*[:：]\\s*\\*\\*|${DEP_KEY}\\s*[:：])\\s*(.*)$`, "i");
const DEP_HEADING = new RegExp(`^(?:#{1,6}\\s+${DEP_KEY}|(?:-\\s+)?\\*\\*${DEP_KEY}\\*\\*)$`, "i");
const DEP_VALUE_KEY = new RegExp(`^${DEP_KEY}\\s*[:：]\\s*`, "i");
/** GitHub の GraphQL の Int に入る番号だけを読む。超える番号を問い合わせると毎回失敗するため。 */
const isIssueNumber = (n) => Number.isInteger(n) && n > 0 && n <= 2_147_483_647;
/** 値の終わりになる見出し。太字だけの行でも #12 を含むものは値として読む（読み落とすより読みすぎのほうが安全なため）。 */
const isHeadingLine = (line) => /^#{1,6}\s/.test(line) || (/^\*\*.+\*\*\s*[:：]?$/.test(line) && !/#\d/.test(line));

/** 依存の値の行を読む。空・_No response_・先頭が「なし」なら依存なしで、括弧の中の番号も拾わない。 */
function readDependencyValue(lines) {
  const rows = lines.map((l) => l.replace(/^(?:-\s+)?(?:\[[ xX]\]\s*)?/, "").trim()).filter((l) => l && l !== "_No response_");
  // 値の先頭の語（Parent: 依存: なし）と太字（依存: **なし**）を外してから なし を見る
  const first = (rows[0] ?? "").replace(DEP_VALUE_KEY, "").replace(/^\*+\s*/, "");
  if (!rows.length || first.startsWith("なし")) return { numbers: [], external: [], unreadable: false };
  const external = [];
  const keep = (o, r, n) => {
    if (isIssueNumber(Number(n))) external.push(`${o}/${r}#${n}`);
    return " ";
  };
  // 別リポジトリの形を先に取り除く（残りの #n を同じリポジトリの番号と取り違えないため）。
  // 長さの上限は GitHub の決まり（owner 39、repo 100）。上限がないと長い語で 2 乗の時間がかかる
  const rest = rows.join("\n")
    .replace(/https?:\/\/github\.com\/([\w.-]{1,39})\/([\w.-]{1,100})\/(?:issues|pull)\/(\d+)/gi, (_, o, r, n) => keep(o, r, n))
    .replace(/([\w.-]{1,39})\/([\w.-]{1,100})#(\d+)/g, (_, o, r, n) => keep(o, r, n));
  const numbers = [...rest.matchAll(/#(\d+)/g)].map((m) => Number(m[1])).filter(isIssueNumber);
  return { numbers, external, unreadable: !numbers.length && !external.length };
}

/**
 * Issue の本文から依存を読む。進行役の src/intake.ts の issueDependencies と同じ読み方にする。
 * 1 行の形（依存する作業: #a, #b・依存: #n・Parent: #n）と、見出しの形（### 依存する作業・### 依存・### Parent・太字だけの行）を読む。
 * 見出しの形と値が空の 1 行の形は、次の空でない行から、次の見出しか値のあとの空行までを値にする。
 * コードフェンスと引用の中は読まない。節の種類では外さない。読み落とすと古い main から切ることになるため。
 * 返り値: { declared, numbers（昇順）, external（owner/repo#n、辞書順）, unreadable }
 */
export function issueDependencies(body) {
  const numbers = new Set();
  const external = new Set();
  let declared = false;
  let unreadable = false;
  const take = (lines) => {
    const r = readDependencyValue(lines);
    for (const n of r.numbers) numbers.add(n);
    for (const e of r.external) external.add(e);
    if (r.unreadable) unreadable = true;
  };
  let value = null; // 読んでいる途中の値の行（null は値の外）
  const flush = () => {
    if (value !== null) take(value);
    value = null;
  };
  let fence = null;
  for (const raw of String(body ?? "").split(/\r?\n/)) {
    const f = /^\s*(`{3,}|~{3,})(.*)$/.exec(raw);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !f[2].trim()) fence = null;
      continue;
    }
    if (f) {
      fence = f[1];
      continue;
    }
    const line = raw.trim();
    if (line.startsWith(">")) continue;
    const one = DEP_ONE_LINE.exec(line);
    if (one || DEP_HEADING.test(line)) {
      flush();
      declared = true;
      if (one?.[1]) take([one[1]]);
      else value = [];
      continue;
    }
    if (value === null) continue;
    if (!line) {
      if (value.length) flush();
    } else if (isHeadingLine(line)) flush();
    else value.push(line);
  }
  flush();
  return { declared, numbers: [...numbers].sort((a, b) => a - b), external: [...external].sort(), unreadable };
}

/**
 * 拾い上げ候補の機械の足切り。
 * issues: [{ number, title, body, labels: [name], author }]
 * openPrRefs: Set<number> — 開いた PR が本文やブランチ名で指している Issue の番号
 * opts.label: 拾い上げのラベル（既定 pdca:auto）。null なら全件を対象にして足切りだけ見る（診断の目安）。
 * opts.allowedAuthors: 本文の書き手の許可リスト（公開リポジトリで第三者の Issue を拾わないため）
 * 足切りは目安です。ラベルの付いた Issue が外れたときは、黙って捨てずに理由を返す（labeledButExcluded）。
 */
export function triageIssues(issues, openPrRefs, opts = {}) {
  const label = opts.label === undefined ? INTAKE_LABEL : opts.label;
  const allowed = opts.allowedAuthors ? new Set(opts.allowedAuthors.map((a) => a.toLowerCase())) : null;
  const exclude = new Set((opts.excludeLabels ?? EXCLUDE_LABEL_NAMES).map((l) => l.toLowerCase()));
  const candidates = [];
  const excluded = [];
  const labeledButExcluded = [];
  for (const i of issues) {
    const labels = (i.labels ?? []).map((l) => String(l));
    const hasLabel = !label || labels.includes(label);
    const why = [];
    if (allowed && !allowed.has(String(i.author ?? "").toLowerCase())) why.push(`書き手（${i.author}）が許可リストにありません。`);
    for (const l of labels) if (exclude.has(l.toLowerCase())) why.push(`除外のラベル ${l} があります。`);
    if (openPrRefs.has(i.number)) why.push("開いた PR があります。");
    if (/^\s*-\s\[[ xX]\]\s+#\d+/m.test(i.body ?? "")) why.push("子 Issue のチェックリストを持つ親 Issue です。");
    if (/決める|決めて|判断|食い違い|方針を/.test(i.title ?? "")) why.push("題が判断を求めています。");
    if (/^\s*\[人手\]/.test(i.title ?? "")) why.push("題が人の手の作業を示しています。");
    const sections = issueSections(i.body);
    const inKinds = (kinds, re) => sections.some((s) => kinds.includes(s.kind) && s.lines.some((l) => re.test(l)));
    if (inKinds(["any", "write", "dod", "other"], /(^|[\s`(（/])\.claude\//)) why.push("本文が .claude/ を挙げています（進行役が書き込みを拒否する場所です）。");
    if (inKinds(["any", "write"], /(^|[\s`(（/])\.github\//)) why.push("触る範囲に .github/ があります（進行役が書き込みを拒否する場所です）。");
    const eye = sections.filter((s) => s.kind === "dod" || s.kind === "any").flatMap((s) => s.lines).filter((l) => HUMAN_EYE.test(l) && !/playwright/i.test(l));
    // 人の目の確認は足切りにしない。PR の本文の「人が確かめること」に回す（intake-contract.md §2・§4）
    const flags = eye.length ? ["完了条件に人の目か実機の確認があります（PR の本文で人に回します）。"] : [];
    const reasons = [...new Set(why)];
    if (!hasLabel) {
      excluded.push({ number: i.number, title: i.title, reasons: [`拾い上げのラベル ${label} がありません。`, ...reasons], labeled: false });
    } else if (reasons.length) {
      const e = { number: i.number, title: i.title, reasons, labeled: Boolean(label) };
      excluded.push(e);
      if (label) labeledButExcluded.push(e);
    } else {
      // 着地の判定は git と GitHub を見るので進行役が行う（intake-contract.md §2）。ここでは印だけを付ける。
      // flags には入れない。診断は flags の数を「人の確認がある件数」として出すため
      const deps = issueDependencies(i.body);
      // unreadableDependencies: 依存の行はあるが値を読めない。契約 §2 で、進行役はこれを永久に満たされない依存として拾わない
      candidates.push({ number: i.number, title: i.title, flags, hasDependencies: deps.numbers.length > 0 || deps.external.length > 0, unreadableDependencies: deps.unreadable === true });
    }
  }
  return { candidates, excluded, labeledButExcluded };
}

/** 開いた PR の本文・題・ブランチ名から、指している Issue の番号を集める。日付らしい数は読まない。 */
export function prIssueRefs(prs) {
  const refs = new Set();
  for (const pr of prs) {
    const text = `${pr.title ?? ""}\n${pr.body ?? ""}`;
    for (const m of text.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+#(\d+)/gi)) refs.add(Number(m[1]));
    const branch = String(pr.headRefName ?? "").replace(/\d{4}-\d{2}-\d{2}|\d{8}[a-z]?/gi, "");
    const nums = [...branch.matchAll(/(?:^|[/_-])(\d{1,6})(?=$|[/_-])/g)].map((m) => Number(m[1]));
    if (nums.length) refs.add(nums[nums.length - 1]);
  }
  return refs;
}

// ---------------------------------------------------------------- 判定に使うコマンドの案

const BLOCK_SCALAR = /^[|>][+-]?\d?[+-]?$/;

/**
 * CI のワークフローのステップを素朴に読む（YAML の解析器は使わない）。
 * 返すのは [{ cwd, lines: [コマンドの行], expr }]。expr は ${{ }} を含むので案にできない印。
 */
export function ciRunSteps(yamlText) {
  const lines = String(yamlText).split(/\r?\n/);
  const indentOf = (s) => s.search(/\S/);
  const steps = [];
  let topWd = null;
  let jobWd = null;
  let jobIndent = null;
  let k = 0;
  const wdOf = (l) => /^\s*working-directory:\s*["']?([^"'#]+?)["']?\s*(#.*)?$/.exec(l)?.[1] ?? null;
  while (k < lines.length) {
    const line = lines[k];
    if (!line.trim() || line.trim().startsWith("#")) { k++; continue; }
    const ind = indentOf(line);
    if (/^\s*jobs:\s*$/.test(line)) {
      // ジョブの字下げは、jobs: の次の行から読む（2 でも 4 でも）
      let j = k + 1;
      while (j < lines.length && (!lines[j].trim() || lines[j].trim().startsWith("#"))) j++;
      jobIndent = j < lines.length ? indentOf(lines[j]) : ind + 2;
      k++;
      continue;
    }
    if (jobIndent !== null && ind === jobIndent && /^\s*[\w-]+:\s*$/.test(line)) jobWd = null; // 次のジョブ
    const wd = wdOf(line);
    if (wd) {
      const parents = [];
      let cur = ind;
      for (let j = k - 1; j >= 0 && parents.length < 2; j--) {
        const pl = lines[j];
        if (!pl.trim()) continue;
        const pi = indentOf(pl);
        if (pi < cur) { parents.push(pl.trim()); cur = pi; }
      }
      if (parents[0] === "run:" && parents[1] === "defaults:") {
        if (jobIndent !== null && cur >= jobIndent) jobWd = wd;
        else topWd = wd;
      }
      k++;
      continue;
    }
    const dash = /^(\s*)-\s+(.*)$/.exec(line);
    if (!dash || jobIndent === null) { k++; continue; }
    // ステップ（同じ深さの次の "- " か、浅い行の手前まで）
    const d = dash[1].length;
    const keyIndent = d + 2;
    let end = k + 1;
    while (end < lines.length && (!lines[end].trim() || indentOf(lines[end]) > d)) end++;
    const span = [" ".repeat(keyIndent) + dash[2], ...lines.slice(k + 1, end)];
    let run = null;
    let stepWd = null;
    for (let j = 0; j < span.length; j++) {
      const l = span[j];
      if (indentOf(l) !== keyIndent) continue;
      const w = wdOf(l);
      if (w) { stepWd = w; continue; }
      const r = /^\s*run:\s*(.*)$/.exec(l);
      if (!r) continue;
      const v = r[1].trim();
      if (BLOCK_SCALAR.test(v)) {
        const body = [];
        while (j + 1 < span.length && (!span[j + 1].trim() || indentOf(span[j + 1]) > keyIndent)) {
          j++;
          if (span[j].trim()) body.push(span[j].trim());
        }
        run = v.startsWith(">") ? [body.join(" ")] : body;
      } else if (v) run = [v.replace(/^["']|["']$/g, "")];
    }
    if (run && run.length) {
      const joined = [];
      for (const l of run) {
        if (joined.length && /\\$/.test(joined[joined.length - 1])) joined[joined.length - 1] = joined[joined.length - 1].replace(/\\$/, "") + " " + l;
        else joined.push(l);
      }
      const cwd = stepWd ?? jobWd ?? topWd ?? ".";
      steps.push({ cwd, lines: joined, expr: /\$\{\{/.test(cwd) || joined.some((l) => /\$\{\{/.test(l)) });
    }
    k = end;
  }
  return steps;
}

const GATE_FRAGMENT = [
  /^(npm|pnpm|yarn)\s+(ci|install)(\s+--[\w-]+)*$/,
  /^(npm|pnpm|yarn)\s+(test|t)(\s+--[\w-]+(=\S+)?)*$/,
  /^(npm|pnpm|yarn)\s+run(-script)?\s+[\w:.-]+(\s+--\s+[\w\s=:./-]*)?$/,
  /^npx\s+(tsc|vitest|eslint|playwright|prettier)(\s+[\w=:./-]+)*$/,
  /^dotnet\s+(build|test|restore)(\s+[\w=:./\\-]+)*$/,
  /^(LC_ALL=C\s+)?bash\s+[\w./-]*(lint|check|verify)[\w.-]*\.sh(\s+[\w=:./-]+)*$/,
  /^node\s+[\w./-]*(lint|check|verify)[\w.-]*\.m?js(\s+[\w=:./-]+)*$/,
];
const CONTROL = /^(if|then|else|elif|fi|for|while|do|done|case|esac)\b|\$\(|`/;

/** 1 行が判定に入れてよいコマンドか。&& ; | で分けた断片の全部が許す形に合い、本番に届く名前を呼ばないこと。 */
export function gateLike(line, riskyNames = new Set()) {
  if (CONTROL.test(String(line).trim())) return false;
  const frags = String(line).split(/&&|\|\||;|\|/).map((f) => f.trim()).filter(Boolean);
  if (!frags.length) return false;
  return frags.every((f) => {
    if (!GATE_FRAGMENT.some((re) => re.test(f))) return false;
    const run = /\brun(?:-script)?\s+([\w:.-]+)/.exec(f);
    if (run && (RISKY_NAME_RE.test(run[1]) || riskyNames.has(run[1]))) return false;
    return true;
  });
}

/**
 * 判定のコマンドの案。CI があれば CI のステップを、なければ package.json の scripts の定番と dotnet を使う。
 * workflows: [{ file, text }]、pkgs: [{ file, scripts }]、trackedFiles: string[]、risky: riskyScripts() の結果
 * 返り値: { gates: [{ cwd, cmd, shell, from, note? }], review: [{ cwd, cmd, from, why }], masked: [{ file, name, cmd }] }
 */
export function gateCandidates({ workflows, pkgs, trackedFiles, risky = [] }) {
  const riskyNames = new Set(risky.filter((r) => r.level === "high").map((r) => r.name));
  const lifecycleByDir = new Map();
  for (const r of risky) {
    if (!LIFECYCLE.has(r.name)) continue;
    lifecycleByDir.set(pkgDir(r.file), `${r.name}（${r.cmd}）`);
  }
  const gates = [];
  const review = [];
  for (const w of workflows) {
    if (/deploy|release|publish/i.test(w.file)) continue;
    for (const s of ciRunSteps(w.text)) {
      if (s.expr) { review.push({ cwd: s.cwd, cmd: s.lines.join("\n"), from: w.file, why: "${{ }} を含むので案にできません。" }); continue; }
      const bad = s.lines.filter((l) => !gateLike(l, riskyNames));
      if (bad.length) {
        if (s.lines.some((l) => gateLike(l, riskyNames))) review.push({ cwd: s.cwd, cmd: s.lines.join("\n"), from: w.file, why: `判定に向かない行があります（${bad[0]}）。` });
        continue;
      }
      for (const l of s.lines) {
        const g = { cwd: s.cwd, cmd: l, shell: "bash", from: w.file };
        // Windows の Git Bash の grep は、UTF-8 の locale で日本語の行を誤検知することがある（CI の Linux は C.UTF-8）
        if (/^bash\s+\S+\.sh\b/.test(l)) { g.env = { LC_ALL: "C" }; g.note = "LC_ALL=C で動かします（Git Bash の grep の誤検知を避けるため）。"; }
        gates.push(g);
      }
    }
  }
  if (!gates.length) {
    const lockNames = ["package-lock.json", "npm-shrinkwrap.json"];
    for (const p of pkgs) {
      const dir = pkgDir(p.file);
      const hasLock = lockNames.some((n) => trackedFiles.includes(dir === "." ? n : `${dir}/${n}`));
      const names = ["typecheck", "lint", "build", "test:run", "test"].filter((n) => p.scripts?.[n] && !riskyNames.has(n) && !(n === "test" && p.scripts["test:run"]));
      if (!names.length) continue;
      gates.push({ cwd: dir, cmd: hasLock ? "npm ci" : "npm install --no-save --no-package-lock", shell: "default", from: p.file });
      for (const n of names) gates.push({ cwd: dir, cmd: n === "test" ? "npm test" : `npm run ${n}`, shell: "default", from: p.file });
    }
    const sln = trackedFiles.find((f) => /\.slnx?$/i.test(f));
    if (sln) {
      const dir = pkgDir(sln);
      const name = sln.split("/").pop();
      gates.push({ cwd: dir, cmd: `dotnet build ${name}`, shell: "default", from: sln });
      gates.push({ cwd: dir, cmd: `dotnet test ${name}`, shell: "default", from: sln });
    }
  }
  for (const g of gates) {
    if (/\bnpm\s+(ci|install)\b/.test(g.cmd) && lifecycleByDir.has(g.cwd)) g.note = `要確認: npm ci で ${lifecycleByDir.get(g.cwd)} が動きます。`;
  }
  const masked = [];
  for (const p of pkgs) for (const [name, cmd] of Object.entries(p.scripts ?? {})) {
    if (typeof cmd === "string" && /\|\|\s*(true|exit\s+0)\b|--passWithNoTests|--pass-with-no-tests/.test(cmd)) masked.push({ file: p.file, name, cmd });
  }
  return { gates: dedupeGates(gates), review, masked };
}

function pkgDir(file) {
  return file.includes("/") ? file.split("/").slice(0, -1).join("/") : ".";
}

function dedupeGates(list) {
  const seen = new Set();
  return list.filter((g) => {
    const k = `${g.cwd}\u0000${g.cmd}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// ---------------------------------------------------------------- 定時の起動

/**
 * 定時に進行役の run を起動するタスクを登録する PowerShell。
 * 形は life-editor の register-routines.ps1（このマシンで 22 回続けて動いた実績）にそろえる。
 * いまのユーザーの対話ログオン（サインインしているあいだだけ動く）で、窓を出さない PowerShell から node を起動する。
 * タスクは進行役（gh のログインを持つ側）として動く。子の claude と判定を閉じ込めのユーザーで動かすのは
 * 進行役の仕事（intake-contract.md §6 の「AI のコードの閉じ込め」）で、タスクの Principal には使わない。
 * 夜に Claude を起こさないため、起動は毎日 at から windowHours 時間のあいだだけにする。
 * 電源が切れていて逃した回を夜に追わないよう、StartWhenAvailable は付けない。
 */
export function registerTaskScript({ taskName, harnessDir, nodeExe, at = "11:47", intervalMin = 30, windowHours = 2, limitHours = 4 }) {
  const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
  // 進行役の終了コード（0・3・4）をタスクの「前回の結果」にそのまま渡す。
  // --scheduled は、AI 工程の上限に当たった run を「延ばして終えた」として終了コード 0 で終え、止まりましたのメールを送らない（intake-contract.md §5）
  const inner = `Set-Location -LiteralPath ${q(harnessDir)}; & ${q(nodeExe)} src/cli.ts run --scheduled; if ($null -eq $LASTEXITCODE) { exit 1 }; exit $LASTEXITCODE`;
  return [
    "$ErrorActionPreference = 'Stop'",
    `$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ${q(`-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -Command "${inner.replace(/"/g, '\\"')}"`)} -WorkingDirectory ${q(harnessDir)}`, // project-name-ok: 定時の登録は Windows のタスクスケジューラを使うため
    `$trigger = New-ScheduledTaskTrigger -Daily -At ${q(at)}`,
    `$trigger.Repetition = (New-ScheduledTaskTrigger -Once -At ${q(at)} -RepetitionInterval (New-TimeSpan -Minutes ${Number(intervalMin)}) -RepetitionDuration (New-TimeSpan -Hours ${Number(windowHours)})).Repetition`,
    `$settings = New-ScheduledTaskSettingsSet -WakeToRun -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours ${Number(limitHours)}) -DontStopOnIdleEnd -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries:$false`,
    `$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\\$env:USERNAME" -LogonType Interactive -RunLevel Limited`,
    `Register-ScheduledTask -TaskName ${q(taskName)} -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description ${q(`${TASK_MARKER} pdca-harness の run を定時に起動します。`)} -Force | Out-Null`,
    `Get-ScheduledTask -TaskName ${q(taskName)} | Select-Object TaskName,State | Format-List`,
  ].join("\n");
}

export function unregisterTaskScript(taskName) {
  return `Unregister-ScheduledTask -TaskName '${String(taskName).replace(/'/g, "''")}' -Confirm:$false`;
}

// ---------------------------------------------------------------- 版と結果のまとめ

/** "2.1.292" と "2.1.291" を比べ、a が新しければ正の数。 */
export function compareVersions(a, b) {
  const pa = String(a).match(/\d+/g)?.map(Number) ?? [];
  const pb = String(b).match(/\d+/g)?.map(Number) ?? [];
  for (let k = 0; k < Math.max(pa.length, pb.length); k++) {
    const d = (pa[k] ?? 0) - (pb[k] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** powercfg /query の出力から、電源接続時のスリープまでの秒数を読む（言語に依らず「AC」の行の 16 進数）。 */
export function acSleepSeconds(powercfgText) {
  for (const line of String(powercfgText).split(/\r?\n/)) {
    if (!/\bAC\b/.test(line)) continue;
    const m = /0x([0-9a-fA-F]+)/.exec(line);
    if (m) return parseInt(m[1], 16);
  }
  return null;
}

/**
 * 訓練の記録（ledger/drills/<name>-*.json の中身）が通ったものか。
 * ok が true で、確かめた項目（checks）が 1 つ以上あって全部真であることを求める。checks は
 * 進行役の今の訓練の形（{名前: 真偽}）と、配列（[{ok}]）の両方を読む。
 */
export function drillPassed(j) {
  if (!j || typeof j !== "object" || j.ok !== true) return false;
  const c = j.checks;
  if (Array.isArray(c)) return c.length > 0 && c.every((x) => x === true || x?.ok === true || x?.pass === true);
  if (c && typeof c === "object") { const v = Object.values(c); return v.length > 0 && v.every((x) => x === true); }
  return false;
}

/** 進行役の confinement.tokenFile の既定（進行役の src/config.ts の DEFAULT_TOKEN_FILE と同じ）。 */
export const DEFAULT_TOKEN_FILE = "%LOCALAPPDATA%/pdca-harness/claude-token.dpapi";

/**
 * 無人用のログインがどこにあるか。閉じ込め（harness.json の confinement）があれば、子の claude と使用率の読み取りは
 * confinement.tokenFile のトークン（こうだいさんだけが復号できる DPAPI のファイル）で動くので、そのファイルを返す。
 * なければ claudeConfigDir の .credentials.json を返す。%NAME% は env で展開し、展開できなければ残す。
 */
export function unattendedLogin(cfg, configDir, env = process.env) {
  const conf = cfg && typeof cfg.confinement === "object" && cfg.confinement !== null ? cfg.confinement : null;
  if (!conf) return { kind: "credentials", path: join(configDir, ".credentials.json") };
  const raw = typeof conf.tokenFile === "string" ? conf.tokenFile : DEFAULT_TOKEN_FILE;
  const path = raw.replace(/%([^%]+)%/g, (m, name) => {
    const key = Object.keys(env).find((k) => k.toUpperCase() === name.toUpperCase());
    return key === undefined ? m : env[key];
  });
  return { kind: "token", path };
}

/**
 * 同じ名前の訓練の記録のうち、いちばん新しいものだけで判定する（あとで落ちた訓練を、前の合格で隠さない）。
 * records: 新しい順の [{ file, json }]。opts.requireCommit なら json.harnessCommit が要り、
 * opts.isAncestor(commit) が真（今の進行役の履歴に入っている）であること。opts.requireReal なら fake でないこと。
 */
export function drillStatus(records, opts = {}) {
  const latest = records[0];
  if (!latest) return { passed: false, reason: "記録がありません。" };
  const j = latest.json;
  if (!drillPassed(j)) return { passed: false, file: latest.file, reason: `いちばん新しい記録（${latest.file}）が通っていません。` };
  // requireReal: "explicit" は記録が fake: false と書いているときだけ通す。true は fake: true の記録だけを落とす（今の tamper の記録は fake を書かない）
  if (opts.requireReal === "explicit" && j.fake !== false) return { passed: false, file: latest.file, reason: `${latest.file} が本物の claude の記録だと書いていません（fake: false が要ります）。` };
  if (opts.requireReal && j.fake === true) return { passed: false, file: latest.file, reason: `${latest.file} は偽物の claude の記録です。` };
  if (opts.requireCommit) {
    if (typeof j.harnessCommit !== "string" || !/^[0-9a-f]{7,64}$/i.test(j.harnessCommit)) return { passed: false, file: latest.file, reason: `${latest.file} に進行役の commit（harnessCommit）がありません。` };
    if (!opts.isAncestor?.(j.harnessCommit)) return { passed: false, kind: "not-in-history", file: latest.file, reason: `${latest.file} の commit ${j.harnessCommit.slice(0, 7)} が今の進行役の履歴にありません。` };
    const changed = opts.changedSince?.(j.harnessCommit);
    if (changed) return { passed: false, file: latest.file, reason: `${latest.file} の訓練のあとで、柵に関わるファイルが変わりました（${changed}）。訓練をやり直してください。` };
  }
  return { passed: true, file: latest.file, version: j.claudeVersion ?? null };
}

/**
 * 診断の直し方の文。訓練の記録の commit が今の進行役の履歴にないときは、改修ではなく記録の取り直しを案内する。
 * squash merge は訓練を回した commit を main に残さないため、改修が入っていても記録が無効になる。
 * otherOk: 訓練のほかの条件（能力の申告など）がそろっているか。そろっていなければ base の後ろに足す。
 */
export function drillFix(base, name, drill, otherOk) {
  if (drill?.kind !== "not-in-history") return base;
  const hint = `squash merge で訓練の記録の commit が main から消えた可能性が高いです。進行役の main の上で npm run drill -- ${name} をやり直すか、記録を含む PR を merge commit（Create a merge commit）で入れてください。`;
  return otherOk ? hint : `${base} ${hint}`;
}

/**
 * gates.json の中身の誤り（check.mjs の検査と同じ規則に、持ち時間の上限を足したもの）。誤りがなければ空の配列。
 * check.mjs は単体で写されるので lib を import できない。規則を変えるときは両方をそろえる。
 */
export function gatesProblems(spec) {
  const out = [];
  if (!spec || !Array.isArray(spec.gates) || spec.gates.length === 0) return ["gates が空か、配列ではありません。"];
  const b = spec.budgetMin === undefined ? 28 : Number(spec.budgetMin);
  if (!Number.isFinite(b) || b <= 0 || b >= 30) out.push("budgetMin は 0 より大きく 30 未満にしてください（進行役の打ち切りは 30 分です）。");
  const ids = new Set();
  for (const g of spec.gates) {
    const id = String(g?.id ?? "");
    if (!/^G\d+$/.test(id)) out.push(`id ${id || "(なし)"} は G と番号にしてください。`);
    else if (ids.has(id)) out.push(`id ${id} が重なっています。`);
    ids.add(id);
    if (typeof g?.cmd !== "string" || !g.cmd.trim()) out.push(`${id} の cmd がありません。`);
    const cwd = String(g?.cwd ?? ".").replace(/\\/g, "/");
    if (/^([A-Za-z]:|\/)/.test(cwd) || cwd.split("/").includes("..")) out.push(`${id} の cwd はアプリの中の相対パスにしてください。`);
    const t = g?.timeoutMin === undefined ? 10 : Number(g.timeoutMin);
    if (!Number.isFinite(t) || t <= 0) out.push(`${id} の timeoutMin は正の数にしてください。`);
    if (g?.shell !== undefined && !["bash", "default"].includes(g.shell)) out.push(`${id} の shell は bash か default にしてください。`);
  }
  return out;
}

/** 関門のコマンドが呼ぶ npm scripts の名前（allowScripts の元）。npm test・npm t は test、--prefix と run-script も読む。 */
export function scriptsFromGates(gates) {
  // 進行役の intake.allowScripts の形: ルートの package.json の script は名前だけ、
  // サブフォルダの script は「フォルダ/名前」（関門の cwd と --prefix をつないだフォルダ）。
  // 名前だけで許すと、別のフォルダの同じ名前の script まで動かせるため。
  const folderOf = (cwd, prefix) => {
    const parts = [cwd ?? ".", prefix ?? "."]
      .flatMap((p) => String(p).replace(/\\/g, "/").split("/"))
      .filter((s) => s !== "" && s !== ".");
    return parts.includes("..") ? null : parts.join("/");
  };
  const names = new Set();
  for (const g of gates) {
    for (const part of String(g.cmd ?? "").split(/&&|\|\||;|\|/)) {
      const p = part.trim();
      const run = /^(?:npm|pnpm|yarn)(?:\s+(?:--prefix|-C)\s+(\S+))?\s+run(?:-script)?\s+([\w:.-]+)/.exec(p);
      const test = /^(?:npm|pnpm|yarn)(?:\s+(?:--prefix|-C)\s+(\S+))?\s+(?:test|t)\b/.exec(p);
      const hit = run ? { prefix: run[1], name: run[2] } : test ? { prefix: test[1], name: "test" } : null;
      if (!hit) continue;
      const folder = folderOf(g.cwd, hit.prefix);
      if (folder === null) continue;
      names.add(folder === "" ? hit.name : `${folder}/${hit.name}`);
    }
  }
  return [...names];
}

/**
 * Claude Code の許可リスト（settings の JSON）が、コマンドを許し、拒否していないか。
 * "Bash(dotnet *)"・"Bash(dotnet test*)"・"Bash(dotnet test:*)" の形を、前方一致として読む。
 */
export function bashPermits(settings, command) {
  const toRe = (entry) => {
    if (String(entry) === "Bash") return /^.*$/;
    const m = /^Bash\((.*)\)$/.exec(String(entry));
    if (!m) return null;
    const pat = m[1].replace(/:\*$/, "*").replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
    return new RegExp(`^${pat}$`);
  };
  const hit = (list) => (Array.isArray(list) ? list : []).some((e) => toRe(e)?.test(command));
  const p = settings?.permissions ?? {};
  return hit(p.allow) && !hit(p.deny) && !hit(p.ask);
}

/**
 * 診断の項目の内部名と、画面と報告に出す項目名。項目名はここだけで決める。
 * SKILL.md と references/ の文書は、この項目名で項目を呼ぶ（test/pdca-loop.test.mjs が intake-contract.md の §6 の表と照らす）。
 * 目標ごとの項目は、check の goal に目標の id を持ち、checkName が項目名のあとに添える。
 */
export const CHECK_NAMES = {
  // 進行役
  "harness-location": "進行役の置き場",
  "unattended-login": "無人用のログイン",
  "intake-support": "拾い上げ型の目標への対応",
  "confinement": "AI のコードの閉じ込め",
  "remote-scope": "工程の前後でリモートを比べる範囲",
  "secret-shapes": "秘密情報の形の走査",
  "unattended-goals": "目標を指定しない run が拾う目標",
  "running-run": "動いている run",
  "claude-version": "Claude Code の版と書き換え拒否の訓練",
  "dotnet-build": "C# のビルドとテスト",
  "protected-paths": "進行役が書かせない場所",
  // 進行役に置いた拾い上げ型の目標
  "goal-notes": "notes.md の中身",
  "goal-clone": "専用の clone",
  "goal-pending": "承認前の下書き",
  "goal-approval-stalled": "承認が途中で止まった目標",
  "goal-shape": "goal.json と gates.json の形",
  // このプロジェクト
  "unreadable-package": "読めない package.json",
  "github-repo": "GitHub のリポジトリ",
  "visibility": "公開の範囲",
  "branch-protection": "既定のブランチの保護",
  "risky-scripts": "外や本番に届く npm scripts",
  "secret-files": "手元の秘密のファイル",
  "dedicated-clone": "進行役が使う専用の clone",
  "gate-commands": "判定に使うコマンドの案",
  "intake-candidates": "拾い上げの候補",
  "label-clash": "進行役のラベルとの重なり",
  "project-rules": "このプロジェクトの決まりとの関係",
  // この PC
  "node-version": "Node の版",
  "ac-sleep": "電源接続時のスリープ",
  "scheduled-task": "定時タスクの登録",
  "task-name-clash": "同じ名前の定時タスク",
};

/** 画面と報告に出す項目名。目標ごとの項目は「項目名（目標の id）」にする。 */
export function checkName(c) {
  const name = CHECK_NAMES[c.id] ?? c.id;
  return c.goal ? `${name}（${c.goal}）` : name;
}

/** 段ごとに、どの止めか不明が先へ進むのを止めるか。 */
export const STAGES = ["enroll", "schedule"];
export const STAGE_LABEL = { enroll: "目標の登録（enroll）", schedule: "定時の起動（schedule）" };

export function blockersFor(stage, checks) {
  return checks.filter((c) => (c.status === "fail" || c.status === "unknown") && (c.blocks ?? []).includes(stage));
}

export function summarize(checks) {
  const n = { ok: 0, warn: 0, fail: 0, info: 0, unknown: 0 };
  for (const c of checks) n[c.status] = (n[c.status] ?? 0) + 1;
  return n;
}

const MARK = { ok: "OK  ", warn: "注意", fail: "止め", info: "情報", unknown: "不明" };

/** 人が読む形の一覧（日本語）。 */
export function formatChecks(checks, { project, harness }) {
  const lines = [];
  lines.push(`pdca-loop の診断: ${project ?? "(プロジェクト不明)"}  /  進行役: ${harness ?? "(不明)"}`);
  for (const area of ["harness", "project", "target", "machine"]) {
    const list = checks.filter((c) => c.area === area);
    if (!list.length) continue;
    lines.push("");
    lines.push({ harness: "■ 進行役", project: "■ このプロジェクト", target: "■ 進行役に置いた拾い上げ型の目標（承認前の下書きを含む）", machine: "■ この PC" }[area]);
    for (const c of list) {
      lines.push(`  [${MARK[c.status] ?? c.status}] ${checkName(c)}`);
      if (c.detail) for (const d of String(c.detail).split("\n")) lines.push(`         ${d}`);
      if (c.fix && c.status !== "ok") lines.push(`         → ${c.fix}`);
    }
  }
  const n = summarize(checks);
  lines.push("");
  lines.push(`止め ${n.fail} 件・不明 ${n.unknown} 件・注意 ${n.warn} 件・OK ${n.ok} 件・情報 ${n.info} 件`);
  for (const stage of STAGES) {
    const b = blockersFor(stage, checks);
    lines.push(b.length ? `${STAGE_LABEL[stage]}: まだ進めません（${b.map(checkName).join("・")}）。` : `${STAGE_LABEL[stage]}: 進めます。`);
  }
  return lines.join("\n");
}
