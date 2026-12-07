#!/usr/bin/env node
// html-report の発行前チェック。依存なし(Node.js 18 以上)。
// 使い方: node check_report.mjs <report.html>
// 終了コード: ERROR が 1 件でもあれば 1、WARN だけなら 0。
// 使い方の誤り、ファイルを読めないとき、検査中の想定外の例外は 2(ERROR ありの 1 と区別する)。
// 検査の仕様は references/ と SKILL.md の「発行前の確認」に対応する。
// 処理時間は入力の長さに比例する。閉じない < や、閉じタグのない要素が大量にあっても、深い再帰と二乗時間の正規表現は使わない。
// 別の script から import もできる(check と findBreakableSpaces を export する)。import したときは検査を走らせない。
// 語の検査は、同じフォルダの wording.mjs と、rules/japanese.md の言い換えの表を読む(環境変数 HTML_REPORT_WORDS_FILE で読む場所を差し替えられる)。
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadReplacements, findSymbolNumbers, findNumberedCitations, findReplacementWords } from "./wording.mjs";

// ───────────────────────── 文字列の道具 ─────────────────────────
const ENTITIES = { "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const decode = (s) => s.replace(/&(?:nbsp|amp|lt|gt|quot|#39);/g, (m) => ENTITIES[m]);
// タグを取り除く。< と > の両方を含まない文字の連なりだけを 1 つのタグとして読むので、閉じない < が続いても線形で済む
const strip = (s) => decode(s.replace(/<[^<>]+>/g, "")).trim();
// 全角 1、半角 0.5 で数える
const zenLen = (s) => [...s.replace(/\s+/g, "")].reduce((n, c) => n + (c.charCodeAt(0) < 0x80 ? 0.5 : 1), 0);
const list = (items, max = 5) => (items.length > max ? `${items.slice(0, max).join(", ")} ほか ${items.length - max} 件` : items.join(", "));

// open から close までを取り除く。close が見つからなければ、open から末尾までを取り除く。indexOf だけを使うので線形
function removeBlocks(s, open, close) {
  let out = "";
  let pos = 0;
  for (;;) {
    const a = s.indexOf(open, pos);
    if (a < 0) break;
    out += s.slice(pos, a);
    const b = s.indexOf(close, a + open.length);
    if (b < 0) return out;
    pos = b + close.length;
  }
  return out + s.slice(pos);
}

// ───────────────────────── 要素木 ─────────────────────────
// 正規表現だけでは入れ子の div を扱えないので、タグを順に読んで要素の範囲を持つ木を作る。
// script と style の中身は読み飛ばす。閉じタグの抜けは、親の閉じタグで閉じたものとして扱う。
// p・li・dd・dt・td・th・tr などは、HTML の規則どおり、次の兄弟が始まったときに閉じる。
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const RAW = new Set(["script", "style"]);
const RAW_CLOSE = { script: /<\/script\s*>/gi, style: /<\/style\s*>/gi };

// 暗黙の閉じタグ。targets の要素が開いていれば、bounds にぶつかるまでの範囲で、いちばん内側の 1 つを閉じる
const rule = (targets, bounds) => ({ targets: new Set(targets), bounds: new Set(bounds) });
const SECTIONING = ["section", "article", "aside", "nav", "header", "footer", "main", "body", "blockquote", "figure", "details", "dialog", "form", "fieldset", "button", "template"];
const CLOSE_P = rule(["p"], ["td", "th", "caption", "table", "button", "object", "template", "html", "marquee", "applet"]);
const CLOSE_LI = rule(["li"], ["ul", "ol", "menu", "table", "td", "th", ...SECTIONING]);
const CLOSE_DD = rule(["dd", "dt"], ["dl", "table", "td", "th", ...SECTIONING]);
const CLOSE_CELL = rule(["td", "th"], ["tr", "table", "tbody", "thead", "tfoot"]);
const CLOSE_ROW = rule(["tr"], ["table", "tbody", "thead", "tfoot"]);
const CLOSE_TSEC = rule(["tbody", "thead", "tfoot"], ["table"]);
const P_CLOSERS = [
  "address", "article", "aside", "blockquote", "center", "details", "dialog", "dir", "div", "dl", "fieldset", "figcaption", "figure", "footer", "form",
  "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup", "hr", "main", "menu", "nav", "ol", "p", "pre", "section", "summary", "table", "ul",
];
const IMPLICIT = Object.create(null);
for (const n of P_CLOSERS) IMPLICIT[n] = [CLOSE_P];
IMPLICIT.li = [CLOSE_LI, CLOSE_P];
IMPLICIT.dd = IMPLICIT.dt = [CLOSE_DD, CLOSE_P];
IMPLICIT.td = IMPLICIT.th = [CLOSE_CELL];
IMPLICIT.tr = [CLOSE_ROW];
IMPLICIT.tbody = IMPLICIT.thead = IMPLICIT.tfoot = [CLOSE_TSEC];

function parseAttrs(text) {
  const attrs = Object.create(null);
  for (const m of text.matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
    const name = m[1].toLowerCase();
    if (!(name in attrs)) attrs[name] = m[2] ?? m[3] ?? m[4] ?? "";
  }
  return attrs;
}
const classesOf = (el) => (el.attrs.class ?? "").split(/\s+/).filter(Boolean);
const hasClass = (el, c) => classesOf(el).includes(c);
// .mock(data-mock を持つ要素)は案の画面。散文の検査から外す
const isMockEl = (el) => hasClass(el, "mock") || "data-mock" in el.attrs;
const isRefs = (e) => e.name === "ol" && hasClass(e, "refs");
const isLetter = (c) => (c | 32) >= 97 && (c | 32) <= 122;
const isNameChar = (c) => isLetter(c) || (c >= 48 && c <= 58) || c === 45; // 英数字・: ・-

function buildTree(src) {
  const n = src.length;
  const root = { name: "#root", attrs: Object.create(null), children: [], parent: null, start: 0, openEnd: 0, closeStart: n, end: n, inMock: false, ex: false };
  const all = [];
  const stack = [root];
  const open = Object.create(null); // 名前ごとの、いま開いている要素の数
  const lastGt = src.lastIndexOf(">");
  const special = /[>"']/g;
  // ここから始まる属性部の走査は必ず失敗する、という範囲を覚えておく(閉じない引用符が続くとき、同じ所を何度も走査しない)
  let deadFrom = Infinity;
  let deadTo = -1;
  // 開きタグの属性部の終わり(> の位置)。引用符の中の > は数えない。見つからなければ -1
  const tagEnd = (from) => {
    let i = from;
    for (;;) {
      if (i >= deadFrom && i <= deadTo) return -1;
      special.lastIndex = i;
      const m = special.exec(src);
      if (!m) {
        deadFrom = i;
        deadTo = n;
        return -1;
      }
      const ch = src[m.index];
      if (ch === ">") return m.index;
      const q = src.indexOf(ch, m.index + 1);
      if (q < 0) {
        deadFrom = i;
        deadTo = m.index;
        return -1;
      }
      i = q + 1;
    }
  };
  const finish = (el, at) => {
    el.closeStart = el.end = at;
  };
  // stack[k] より上の要素を、タグなしで閉じる
  const popAbove = (k, at) => {
    while (stack.length > k + 1) {
      const el = stack.pop();
      open[el.name]--;
      finish(el, at);
    }
  };
  const findOpen = (r) => {
    for (let k = stack.length - 1; k > 0; k--) {
      const nm = stack[k].name;
      if (r.targets.has(nm)) return k;
      if (r.bounds.has(nm)) return -1;
    }
    return -1;
  };
  const closeImplied = (name, at) => {
    for (const r of IMPLICIT[name] || []) {
      let any = false;
      for (const t of r.targets) if (open[t] > 0) any = true;
      if (!any) continue;
      const k = findOpen(r);
      if (k < 1) continue;
      popAbove(k, at);
      const el = stack.pop();
      open[el.name]--;
      finish(el, at);
    }
  };

  let pos = 0;
  while (pos < n) {
    const lt = src.indexOf("<", pos);
    if (lt < 0 || lt > lastGt) break;
    let k = lt + 1;
    const closing = src.charCodeAt(k) === 47;
    if (closing) k++;
    if (!isLetter(src.charCodeAt(k))) {
      pos = lt + 1;
      continue;
    }
    let e = k + 1;
    while (e < n && isNameChar(src.charCodeAt(e))) e++;
    const gt = tagEnd(e);
    if (gt < 0) {
      pos = lt + 1;
      continue;
    }
    const name = src.slice(k, e).toLowerCase();
    pos = gt + 1;

    if (closing) {
      if (!open[name]) continue;
      for (let j = stack.length - 1; j > 0; j--) {
        if (stack[j].name !== name) continue;
        popAbove(j, lt);
        const el = stack.pop();
        open[name]--;
        el.closeStart = lt;
        el.end = pos;
        break;
      }
      continue;
    }

    closeImplied(name, lt);
    const parent = stack[stack.length - 1];
    const rawAttrs = src.slice(e, gt).trimEnd();
    const selfClosing = rawAttrs.endsWith("/");
    const el = { name, attrs: parseAttrs(selfClosing ? rawAttrs.slice(0, -1) : rawAttrs), children: [], parent, start: lt, openEnd: pos, closeStart: pos, end: pos, inMock: false, ex: false };
    el.inMock = parent.inMock || isMockEl(el);
    el.ex = parent.ex || RAW.has(name) || name === "pre" || isMockEl(el) || isRefs(el);
    parent.children.push(el);
    all.push(el);
    if (VOID.has(name) || selfClosing) continue;
    if (RAW.has(name)) {
      const closeRe = RAW_CLOSE[name];
      closeRe.lastIndex = pos;
      const cm = closeRe.exec(src);
      el.closeStart = cm ? cm.index : n;
      el.end = cm ? closeRe.lastIndex : n;
      pos = el.end;
      continue;
    }
    stack.push(el);
    open[name] = (open[name] || 0) + 1;
  }
  popAbove(0, n);
  return { root, all };
}

// 子孫を文書順に返す。再帰せず、明示したスタックで辿る
function* walk(el) {
  const stack = [[el.children, 0]];
  while (stack.length) {
    const top = stack[stack.length - 1];
    if (top[1] >= top[0].length) {
      stack.pop();
      continue;
    }
    const c = top[0][top[1]++];
    yield c;
    if (c.children.length) stack.push([c.children, 0]);
  }
}

// 範囲を取り除いた文字列を返す(from〜to の部分だけを対象にできる)。ranges は mergeRanges の結果(昇順で重ならない)
function mergeRanges(ranges) {
  const out = [];
  for (const r of ranges.slice().sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else out.push([r[0], r[1]]);
  }
  return out;
}
function cut(src, ranges, from = 0, to = src.length) {
  let lo = 0;
  let hi = ranges.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ranges[mid][1] <= from) lo = mid + 1;
    else hi = mid;
  }
  let out = "";
  let pos = from;
  for (let i = lo; i < ranges.length && ranges[i][0] < to; i++) {
    const [a, b] = ranges[i];
    const s = Math.max(a, from);
    if (s > pos) out += src.slice(pos, s);
    pos = Math.max(pos, Math.min(b, to));
  }
  return out + src.slice(pos, to);
}

// ───────────────────────── 数字と助数詞の間の折り返し ─────────────────────────
// 数字と助数詞の間の半角スペースは、折り返しの位置になる(「2027 / 年 4 月」)。
// 見出し・リード文・タイルのラベル・図のラベルでは、その間を &nbsp;(U+00A0)にするか、日付や数量のまとまりを .nobr で包む。
// 助数詞の一覧は、検査(check)と書き換え(nbsp.mjs の applyNbsp)で同じものを使う。
const COUNTER_WORDS = [
  // 2 字以上の語は、1 字の語より前に置く(「年間」を「年」で切らない)
  "か月", "ヶ月", "ヵ月", "カ月", "時間", "週間", "日間", "年間", "月間", "分間", "万円", "億円", "ミリ秒", "段階", "項目", "文字", "通り", "か所", "箇所", "ヶ所",
  "年", "月", "日", "時", "分", "秒", "週", "つ", "点", "件", "段", "案", "枚", "本", "人", "行", "版", "個", "回", "種", "軸", "円", "倍", "割", "字", "文", "語", "章", "節", "列", "台", "名", "社", "冊", "度", "歳", "階", "位", "番", "期", "桁", "万", "億",
];
const COUNTER_LATIN = ["KB", "MB", "GB", "TB", "px", "ms", "pt"];
export const COUNTER_SOURCE = `(?:${COUNTER_WORDS.join("|")}|(?:${COUNTER_LATIN.join("|")})(?![A-Za-z])|%)`;
const NUM_SOURCE = "\\d[\\d,.]*";
// 数字 + 半角スペース + 助数詞。スペースの位置を取る
const NUM_UNIT_RE = new RegExp(`(${NUM_SOURCE})( +)(?=${COUNTER_SOURCE})`, "g");
// 「2027 年 4 月 30 日」のように続く語のまとまり(メッセージに出す語)
const CHAIN_RE = new RegExp(`${NUM_SOURCE} +${COUNTER_SOURCE}(?: *${NUM_SOURCE} +${COUNTER_SOURCE})*`, "g");

// HTML コメントを、同じ長さの別の文字に置き換える(位置を変えずにコメントの中身を読ませない)
function maskComments(s) {
  let out = "";
  let pos = 0;
  for (;;) {
    const a = s.indexOf("<!--", pos);
    if (a < 0) break;
    out += s.slice(pos, a);
    const b = s.indexOf("-->", a + 4);
    const end = b < 0 ? s.length : b + 3;
    out += "\u0002".repeat(end - a);
    pos = end;
  }
  return out + s.slice(pos);
}

// 折り返しを守る対象の要素。見出し・リード文・タイルのラベル・図のラベル(結論カードの見出しは h3)
function nbspKind(el) {
  if (el.name === "h1" || el.name === "h2" || el.name === "h3" || el.name === "figcaption") return el.name;
  if (hasClass(el, "lede")) return ".lede";
  if (hasClass(el, "hbar-label")) return ".hbar-label";
  if (hasClass(el, "l") && el.parent && underClass(el.parent, "tile")) return ".tile .l";
  return null;
}

// el 自身か祖先に class cls があるか。結果を要素に覚えさせるので、深い入れ子でも全体で線形に済む
function underClass(el, cls) {
  const path = [];
  let found = false;
  for (let cur = el; cur; cur = cur.parent) {
    const memo = cur.under && cur.under[cls];
    if (memo !== undefined) {
      found = memo;
      break;
    }
    path.push(cur);
    if (hasClass(cur, cls)) {
      found = true;
      break;
    }
  }
  for (const n of path) (n.under ||= Object.create(null))[cls] = found;
  return found;
}

// 対象の要素の文字の中にある「数字 + 普通の半角スペース + 助数詞」の、スペースの位置を返す: { kind, index, word }[]。
// svg・code・pre・script・style・.mock・.nobr の中と、タグの属性は見ない。&nbsp; と U+00A0 は普通のスペースではないので対象外。
// src は HTML 全体。tree を渡さなければ、コメントを塞いでから木を作る(index は src の位置)
export function findBreakableSpaces(src, tree = null) {
  const all = (tree || buildTree(maskComments(src))).all;
  const found = [];
  const seen = new Set();
  let covered = 0; // ここまでは、外側の対象がまとめて見た範囲
  for (const el of all) {
    const kind = nbspKind(el);
    if (!kind || el.ex || el.start < covered) continue;
    // 見出しやラベルの長さではない要素は読まない(閉じタグの抜けで、後ろの本文まで飲み込んだ要素を文字ごとに舐めない)
    if (el.closeStart - el.openEnd > 3000) continue;
    covered = el.end;
    const skipped = []; // 中身を読まない子孫
    const tags = []; // タグそのもの
    for (const d of walk(el)) {
      if (RAW.has(d.name) || d.name === "svg" || d.name === "code" || d.name === "pre" || hasClass(d, "nobr") || isMockEl(d)) skipped.push([d.start, d.end]);
      else {
        tags.push([d.start, d.openEnd]);
        if (d.closeStart < d.end) tags.push([d.closeStart, d.end]);
      }
    }
    // タグと除外した子孫を抜いた文字を 1 本の文字列にする。除外した子孫の跡には区切りの文字を入れ、その前後の語をつなげない
    let text = "";
    const where = [];
    const add = (a, b) => {
      for (let i = a; i < b; i++) {
        text += src[i];
        where.push(i);
      }
    };
    let pos = el.openEnd;
    for (const [a, b] of mergeRanges([...skipped, ...tags])) {
      if (b <= el.openEnd) continue;
      if (a >= el.closeStart) break;
      if (a > pos) add(pos, a);
      if (skipped.some((r) => r[0] < b && r[1] > a)) {
        text += "\u0001";
        where.push(-1);
      }
      pos = Math.max(pos, b);
    }
    if (pos < el.closeStart) add(pos, el.closeStart);
    for (const m of text.matchAll(CHAIN_RE)) {
      for (const n of m[0].matchAll(NUM_UNIT_RE)) {
        const from = m.index + n.index + n[1].length;
        for (let k = 0; k < n[2].length; k++) {
          const index = where[from + k];
          if (index < 0 || seen.has(index)) continue;
          seen.add(index);
          found.push({ kind, index, word: m[0] });
        }
      }
    }
  }
  return found;
}

// ───────────────────────── CSS の読み取り ─────────────────────────
const stripCssComments = (css) => removeBlocks(css, "/*", "*/");
const stripJsComments = (js) => removeBlocks(js, "/*", "*/").replace(/(^|[^:\\])\/\/.*$/gm, "$1");

// ルールを平らな一覧にする。@media などは中へ入り、path に外側の条件を残す。
// @keyframes や @font-face は中へ入らず atRule として返す。入れ子は再帰せず、条件のスタックで持つ。
function parseCss(css) {
  const s = stripCssComments(css);
  const rules = [];
  const stack = [];
  let path = [];
  let pathDirty = false;
  // 文字 ch が from 以降に最初に現れる位置。前回の結果が from 以降ならそれを使い、同じ所を何度も探さない
  const cache = Object.create(null);
  const find = (ch, from) => {
    let c = cache[ch];
    if (c === undefined || (c >= 0 && c < from)) c = cache[ch] = s.indexOf(ch, from);
    return c;
  };
  let i = 0;
  while (i < s.length) {
    const open = find("{", i);
    const close = stack.length ? find("}", i) : -1;
    if (close >= 0 && (open < 0 || close < open)) {
      stack.pop();
      pathDirty = true;
      i = close + 1;
      continue;
    }
    if (open < 0) break;
    const semi = find(";", i);
    if (semi >= 0 && semi < open && s.slice(i, semi).trim().startsWith("@")) {
      i = semi + 1;
      continue;
    }
    const prelude = s.slice(i, open).trim();
    if (/^@(media|supports|container|layer|scope)\b/i.test(prelude)) {
      stack.push(prelude);
      pathDirty = true;
      i = open + 1;
      continue;
    }
    let depth = 1;
    let j = open + 1;
    let quote = "";
    for (; j < s.length && depth; j++) {
      const c = s[j];
      if (quote) {
        if (c === "\\") j++;
        else if (c === quote) quote = "";
      } else if (c === '"' || c === "'") quote = c;
      else if (c === "{") depth++;
      else if (c === "}") depth--;
    }
    if (pathDirty) {
      path = stack.slice();
      pathDirty = false;
    }
    rules.push({ selector: prelude, body: s.slice(open + 1, depth ? j : j - 1), path, atRule: prelude.startsWith("@") });
    i = j;
  }
  return rules;
}
// カンマで分けるが、括弧の中のカンマ(:is(.a, .b) など)では分けない
function splitSelectors(sel) {
  const out = [];
  let depth = 0;
  let cur = "";
  for (const c of sel) {
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    if (c === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.map((s) => s.replace(/\s+/g, " "));
}
const DARK_SEL = /^(?::root|html)\[data-theme=["']dark["']\]$/;
const isLightSel = (s) => s === ":root";

// 色: #rgb #rgba #rrggbb #rrggbbaa と rgb() / rgba()。透明度は無視する
function parseColor(v) {
  const s = v.trim().toLowerCase();
  let m = s.match(/^#([0-9a-f]{3,8})$/);
  if (m && [3, 4, 6, 8].includes(m[1].length)) {
    let h = m[1];
    if (h.length <= 4) h = [...h].map((c) => c + c).join("");
    return [0, 2, 4].map((k) => parseInt(h.slice(k, k + 2), 16));
  }
  m = s.match(/^rgba?\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)/);
  if (m) return m.slice(1, 4).map((x) => Math.round(x.endsWith("%") ? (parseFloat(x) * 255) / 100 : parseFloat(x)));
  return null;
}
const hexOf = (rgb) => "#" + rgb.map((n) => n.toString(16).padStart(2, "0")).join("");
const channel = (v) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const hslLightness = ([r, g, b]) => ((Math.max(r, g, b) + Math.min(r, g, b)) / 2 / 255) * 100;
// var(--x) をたどって色にする。map のキーは -- を除いた名前。読めなければ null、トークンがなければ undefined。循環と深すぎる参照は null
function resolveColor(map, name, depth = 0) {
  const v = map[name];
  if (v === undefined) return undefined;
  const ref = v.match(/^var\(\s*--([\w-]+)\s*(?:,.*)?\)$/);
  if (ref) return depth > 5 ? null : resolveColor(map, ref[1], depth + 1);
  return parseColor(v);
}

// 一文の検査に使う要素と、その要素自身の文として数えない子(別の文になる要素と、除外した要素)
const SENTENCE_EL = new Set(["p", "li", "td", "h3", "dd", "figcaption", "caption"]);
const BLOCKISH = new Set([
  ...SENTENCE_EL, "ul", "ol", "dl", "table", "thead", "tbody", "tfoot", "tr", "th", "div", "figure", "section", "article", "aside", "nav", "header", "footer",
  "main", "details", "summary", "pre", "blockquote", "h1", "h2", "h4", "h5", "h6", "form", "fieldset", "svg", "script", "style",
]);

// ───────────────────────── 検査 ─────────────────────────
export function check(source) {
  const errors = [];
  const warns = [];
  const error = (m) => errors.push(m);
  const warn = (m) => warns.push(m);

  // ───────────────────────── 下ごしらえ ─────────────────────────
  const clean = removeBlocks(source.replace(/^﻿/, ""), "<!--", "-->");
  const { root, all } = buildTree(clean);
  const innerOf = (el) => clean.slice(el.openEnd, el.closeStart);
  // 要素自身の文: 別の文になる子(p・li・ul など)と、除外した子(.mock など)を取り除いた HTML
  const ownHtml = (el) => {
    let out = "";
    let pos = el.openEnd;
    for (const c of el.children) {
      if (c.ex || BLOCKISH.has(c.name)) {
        out += clean.slice(pos, c.start);
        pos = c.end;
      }
    }
    return out + clean.slice(pos, el.closeStart);
  };
  const byId = new Map();
  for (const e of all) if (e.attrs.id && !byId.has(e.attrs.id)) byId.set(e.attrs.id, e);

  const rangesOf = (pred) => all.filter(pred).map((e) => [e.start, e.end]);
  const isRaw = (e) => RAW.has(e.name);
  // 散文の検査に使う本文: script・style・参考欄・コード・.mock を除く
  const proseCut = mergeRanges(rangesOf((e) => isRaw(e) || isMockEl(e) || e.name === "pre" || isRefs(e)));
  const bodyHtml = cut(clean, proseCut);
  // テンプレートの文言の検査: コードの見本は除く。「…」だけは案の画面の文言でも使うので .mock の中も除く
  const phCut = mergeRanges(rangesOf((e) => isRaw(e) || e.name === "pre" || e.name === "code"));
  const phCutNoMock = mergeRanges(rangesOf((e) => isRaw(e) || e.name === "pre" || e.name === "code" || isMockEl(e)));

  const styleEls = all.filter((e) => e.name === "style");
  const scriptEls = all.filter((e) => e.name === "script");
  const mainCss = styleEls.filter((e) => e.attrs.id !== "mockup-styles").map((e) => stripCssComments(innerOf(e))).join("\n");
  const mockCss = styleEls.filter((e) => e.attrs.id === "mockup-styles").map((e) => stripCssComments(innerOf(e))).join("\n");
  const mainRules = parseCss(mainCss);
  const mockRules = parseCss(mockCss);
  const scriptTexts = scriptEls.filter((e) => !e.attrs.src).map(innerOf);

  // ───────────────────────── 1. テンプレートの文言の置き忘れ ─────────────────────────
  const placeholders = [
    "REPORT NAME", "YYYY-MM-DD", "を 1 文で", "14字以内で", "出典 N 件", "<b>N</b>", "約 N 分", "https://example.com",
    // template.html の例文。ふつうの文にも出る語(採用する案・比べる対象・案の名前)は、見出しやラベルの形のときだけ見る
    "を 1 文。", "を 1 文(", "1〜2 文。", "を 1 つだけ。", "単位と出典を 1 行で", "決めてほしいことを1行で",
    "(期限があれば日付)", "著者・組織「題名」", "3〜5 文で、事実", "(図の読み方と",
    "<h3>採用する案</h3>", "<h3>保留する案</h3>", "<h3>見送る案</h3>",
    "比べる対象 A", "比べる対象 B", "比べる対象 C", ">案の名前<", ": 案の名前<",
    // 判断カードの例文
    ">選択肢の名前<", ">推す選択肢の名前<",
  ];
  const phText = cut(clean, phCut);
  for (const p of placeholders) {
    if (phText.includes(p)) error(`テンプレートの文言が残っています: 「${p}」`);
  }
  if (cut(clean, phCutNoMock).includes("…")) error("テンプレートの文言が残っています: 「…」");
  if (/lorem ipsum/i.test(strip(cut(clean, mergeRanges(rangesOf(isRaw)))))) warn("Lorem ipsum のダミー文が残っています。題材の実物に近い言葉にします。");

  // ───────────────────────── 2. 外枠 ─────────────────────────
  // Artifact 用に外枠(<html> など)を外したコピーでは、lang を .page に付ける
  const isJa = (v) => /^ja(?:-|$)/i.test((v || "").trim());
  const htmlEl = all.find((e) => e.name === "html");
  const langOk = htmlEl ? isJa(htmlEl.attrs.lang) : all.some((e) => hasClass(e, "page") && isJa(e.attrs.lang));
  if (!langOk) warn('<html lang="ja"> がありません。外枠を外したコピーなら、.page に lang="ja" を付けます。');
  const titleEl = all.find((e) => e.name === "title" && e.parent.name !== "svg");
  const title = titleEl ? strip(innerOf(titleEl)) : "";
  if (!title) error("<title> がありません。");
  else if (/[:：—–-]\s/.test(title)) warn(`<title> に説明が付いています: 「${title}」。2〜4 語の名前だけにします。`);

  // ───────────────────────── 3. 目次と節の対応 ─────────────────────────
  const sectionEls = all.filter((e) => e.name === "section" && !e.inMock);
  const sections = sectionEls.map((e) => e.attrs.id).filter(Boolean);
  const targets = all.filter((e) => !e.inMock && "data-target" in e.attrs).map((e) => e.attrs["data-target"]);
  if (targets.length) {
    if (targets.join("|") !== sections.join("|")) {
      error(`目次の項目と section の id が一致しません。\n    目次: ${targets.join(", ")}\n    節  : ${sections.join(", ")}`);
    }
    // リンクの href が data-target と同じ節を指していないと、クリックしても飛ばない
    for (const a of all.filter((e) => !e.inMock && e.name === "a" && "data-target" in e.attrs)) {
      if (a.attrs.href !== `#${a.attrs["data-target"]}`) error(`目次の href が data-target と違います: href="${a.attrs.href ?? ""}" / data-target="${a.attrs["data-target"]}"`);
    }
    const tocLabels = [...bodyHtml.matchAll(/class="lbl">(.*?)<\/span>/g)].map((m) => strip(m[1]));
    const kickers = [...bodyHtml.matchAll(/<p class="kicker"><span class="no">(\d+)<\/span>(.*?)<\/p>/g)].map((m) => ({ no: Number(m[1]), label: strip(m[2]) }));
    kickers.forEach((k, i) => {
      if (k.no !== i + 1) error(`kicker の番号が順番どおりではありません: ${k.no} 番のところは ${i + 1} 番にします。`);
      if (tocLabels[i] !== undefined && tocLabels[i] !== k.label) error(`目次の分類名と kicker が違います: 目次「${tocLabels[i]}」/ kicker「${k.label}」`);
    });
    const claims = [...bodyHtml.matchAll(/class="toc-claim">(.*?)<\/span>/g)].map((m) => strip(m[1]));
    if (claims.length !== targets.length) error(`目次の一行要約の数(${claims.length})が項目数(${targets.length})と違います。`);
    claims.forEach((c) => {
      if (zenLen(c) > 14) error(`目次の一行要約が 14 字を超えています(全角換算で ${zenLen(c)} 字): 「${c}」`);
    });
  } else if (sections.length > 3) {
    warn(`節が ${sections.length} つありますが、目次がありません。`);
  }

  // ───────────────────────── 4. 見出しが主張の文になっているか ─────────────────────────
  // 直し方が違うので、失敗の理由を分けて伝える。名詞で終わる短い語だけを「分類名」と呼ぶ
  for (const h of all.filter((e) => e.name === "h2" && !e.inMock).map((e) => strip(innerOf(e)))) {
    const endsLikeSentence = /(す|た|ん|い|る|さい|ます)$/.test(h);
    if (/[。.]$/.test(h)) warn(`h2 が句点で終わっています: 「${h}」。見出しに句点は付けません。`);
    else if (/[?？]$|か$/.test(h)) warn(`h2 が疑問文です: 「${h}」。問いでなく、答えの文にします。`);
    else if (!endsLikeSentence) warn(`h2 が分類名のように見えます: 「${h}」。主張の文にします。`);
    else if (zenLen(h) < 10) warn(`h2 が短すぎます(全角換算で ${zenLen(h)} 字): 「${h}」。10 字以上の主張の文にします。`);
  }
  if (!all.some((e) => e.name === "h1" && !e.inMock)) error("h1 がありません。");

  // ───────────────────────── 5. 出典番号の対応 ─────────────────────────
  const bodyNoCode = cut(clean, mergeRanges(rangesOf((e) => isRaw(e) || isMockEl(e) || e.name === "pre" || isRefs(e) || e.name === "code")));
  const cited = new Set([...strip(bodyNoCode).matchAll(/\[(\d+)\]/g)].map((m) => m[1]));
  const defined = new Set(all.map((e) => (e.attrs.id || "").match(/^ref-(\d+)$/)).filter(Boolean).map((m) => m[1]));
  for (const n of cited) if (!defined.has(n)) error(`本文の出典 [${n}] が参考欄にありません。`);
  for (const n of defined) if (!cited.has(n)) warn(`参考欄の ${n} 番は本文で使われていません。`);
  for (const e of all) {
    const m = e.name === "a" && !e.inMock ? (e.attrs.href || "").match(/^#ref-(\d+)$/) : null;
    if (m && !defined.has(m[1])) error(`#ref-${m[1]} へのリンク先がありません。`);
  }

  // ───────────────────────── 6. 一文の長さ(60 字の目安) ─────────────────────────
  for (const e of all) {
    if (e.ex || !SENTENCE_EL.has(e.name)) continue;
    const text = strip(ownHtml(e)).replace(/\[\d+\]/g, "");
    for (const s of text.split(/(?<=。)/)) {
      const len = zenLen(s.replace(/https?:\/\/\S+|~\/\S+/g, ""));
      if (len > 60) warn(`一文が ${len} 字あります: 「${s.slice(0, 40)}…」。60 字を超えたら、分けられないか見直します。`);
    }
  }

  // ───────────────────────── 7. トークン以外の色指定 ─────────────────────────
  const HEX = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b/g;
  // トークンの定義ブロック(:root と、属性や :not() だけを足した :root)。子孫セレクタが付くものは含めない
  const isTokenBlock = (r) => !r.atRule && splitSelectors(r.selector).every((s) => /^(?::root|html)(?:\[[^\]]*\]|:not\([^)]*\))*$/.test(s));
  const hexes = mainRules.filter((r) => !isTokenBlock(r)).flatMap((r) => r.body.match(HEX) || []);
  if (hexes.length) warn(`トークン以外で色を直接書いています: ${[...new Set(hexes)].join(", ")}`);
  const outsideMock = all.filter((e) => !e.inMock);
  const styleHex = outsideMock.filter((e) => /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b/.test(e.attrs.style || "")).length;
  if (styleHex) warn(`style 属性に色を直接書いている要素が ${styleHex} か所あります。`);
  const svgHex = outsideMock.filter((e) => ["fill", "stroke", "stop-color", "flood-color", "color"].some((a) => /^#[0-9a-fA-F]{3,8}$/.test((e.attrs[a] || "").trim()))).length;
  if (svgHex) warn(`fill や stroke に色を直接書いている要素が ${svgHex} か所あります。CSS のトークンで当てます。`);
  // 案の CSS は #mockup-styles に分ける
  const mkInMain = [...new Set(mainRules.filter((r) => !r.atRule).flatMap((r) => splitSelectors(r.selector)).filter((s) => /\.mk-/.test(s)))];
  if (mkInMain.length) warn(`案の CSS(.mk-…)が本体の <style> にあります。<style id="mockup-styles"> に分けます: ${list(mkInMain, 3)}`);
  // 文字: 最小は 13px。日本語のラベルに text-transform: uppercase や広い字間(0.05em 超)を付けない。本体の CSS・案の CSS・style 属性・SVG の font-size 属性を見る
  const smallFont = [];
  const upperCase = [];
  const wideSpacing = [];
  const scanText = (body, where) => {
    for (const m of body.matchAll(/(?:^|[;{\s])font-size\s*:\s*([\d.]+)px/gi)) if (parseFloat(m[1]) < 13) smallFont.push(`${m[1]}px(${where})`);
    for (const m of body.matchAll(/(?:^|[;{\s])font\s*:\s*([^;]*)/gi)) {
      const t = m[1].match(/(?:^|\s)([\d.]+)px(?=$|[\s/])/);
      if (t && parseFloat(t[1]) < 13) smallFont.push(`${t[1]}px(${where})`);
    }
    if (/(?:^|[;{\s])text-transform\s*:\s*uppercase/i.test(body)) upperCase.push(where);
    for (const m of body.matchAll(/(?:^|[;{\s])letter-spacing\s*:\s*(-?[\d.]+)(em|rem|px)/gi)) {
      if (parseFloat(m[1]) > (m[2] === "px" ? 0.65 : 0.05)) wideSpacing.push(`${m[1]}${m[2]}(${where})`);
    }
  };
  for (const r of [...mainRules, ...mockRules]) if (!r.atRule) scanText(r.body, r.selector.replace(/\s+/g, " ").slice(0, 40));
  for (const e of all) {
    if (e.attrs.style) scanText(e.attrs.style, `<${e.name}> の style 属性`);
    const fs = e.name === "text" ? (e.attrs["font-size"] || "").match(/^([\d.]+)(?:px)?$/) : null;
    if (fs && parseFloat(fs[1]) < 13) smallFont.push(`${fs[1]}(svg の font-size 属性)`);
  }
  if (smallFont.length) warn(`13px 未満の文字があります: ${list(smallFont, 4)}。最小の文字は 13px にします。`);
  if (upperCase.length || wideSpacing.length) {
    warn(`日本語のラベルに text-transform: uppercase や広い字間(0.05em 超)は付けません: ${list([...upperCase.map((w) => `uppercase(${w})`), ...wideSpacing], 4)}`);
  }

  // ───────────────────────── 8. 数字タイルと内訳バー ─────────────────────────
  // 数字の後ろに単位の span(<span class="u">か月</span>)が付いても、数字を .nobr で包んでも、先頭の数字を読む
  const tiles = [...bodyHtml.matchAll(/class="tile[^"]*"><span class="n">(?:<span[^>]*>)?\s*([\d,.]+)(?=[^\d,.]*<\/span>)/g)].map((m) => Number(m[1].replace(/,/g, "")));
  const dist = [...bodyHtml.matchAll(/class="dist"[\s\S]*?<\/div>/g)].flatMap((m) => [...m[0].matchAll(/flex:\s*([\d.]+)/g)].map((x) => Number(x[1])));
  if (tiles.length && dist.length && tiles.slice().sort().join() !== dist.slice().sort().join()) {
    warn(`数字タイル(${tiles.join(", ")})と内訳バー(${dist.join(", ")})の数が一致しません。`);
  }

  // ───────────────────────── 9. 色だけで状態を伝えていないか ─────────────────────────
  const emptyChips = [...bodyHtml.matchAll(/<span class="chip[^"]*">\s*<\/span>/g)].length;
  if (emptyChips) error(`文字のないチップが ${emptyChips} 個あります。色だけで状態を伝えています。`);

  // ───────────────────────── 10. テーマの切り替え ─────────────────────────
  const themeValues = new Set(outsideMock.filter((e) => e.name === "button" && "data-theme-set" in e.attrs).map((e) => e.attrs["data-theme-set"]));
  const missingThemeButtons = ["light", "dark"].filter((v) => !themeValues.has(v));
  if (missingThemeButtons.length) {
    error(`ライト / ダークの切り替えボタンがありません: ${missingThemeButtons.map((v) => `data-theme-set="${v}"`).join(", ")}`);
  } else {
    if (!scriptTexts.some((t) => t.includes("html-report-theme"))) warn("テーマを決める script(localStorage の html-report-theme)がありません。");
    if (!scriptTexts.some((t) => t.includes("data-theme-set") || t.includes("themeSet"))) warn("切り替えボタンを動かす script がありません。");
  }
  if (/prefers-color-scheme\s*:\s*dark/i.test(mainCss + "\n" + mockCss)) {
    warn("prefers-color-scheme: dark が残っています。ダークは OS に追従させず、切り替えボタンで選んだときだけ使います。");
  }
  if (scriptTexts.some((t) => /prefers-color-scheme/i.test(stripJsComments(t)))) {
    warn("script が prefers-color-scheme を見ています。ダークは OS に追従させません。");
  }

  // ───────────────────────── 11. 外部読み込み ─────────────────────────
  const scriptAllowed = (src) => {
    let u;
    try {
      const s = src.trim();
      u = new URL(s.startsWith("//") ? `https:${s}` : s);
    } catch {
      return false;
    }
    if (u.protocol !== "https:") return false;
    if (["cdnjs.cloudflare.com", "unpkg.com", "cdn.tailwindcss.com", "code.jquery.com"].includes(u.hostname)) return true;
    return u.hostname === "cdn.jsdelivr.net" && u.pathname.startsWith("/npm/");
  };
  for (const s of scriptEls) {
    if (s.attrs.src !== undefined && !scriptAllowed(s.attrs.src)) {
      error(`許可していない外部 script です: ${s.attrs.src}。許可は次の https だけです: cdnjs.cloudflare.com, cdn.jsdelivr.net/npm/, unpkg.com, cdn.tailwindcss.com, code.jquery.com`);
    }
  }
  if (scriptTexts.some((t) => /\b(?:alert|confirm|prompt)\s*\(|\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket/.test(stripJsComments(t)))) {
    warn("script が alert・confirm・prompt か外部通信(fetch など)を使っています。案のデモは外部と通信しない決まりです。");
  }
  const FONT_FAMILIES = ["BIZ UDPGothic", "BIZ UDPMincho", "Noto Sans JP", "Noto Serif JP", "Zen Kaku Gothic New", "IBM Plex Sans JP", "M PLUS 1p", "IBM Plex Mono"];
  for (const l of all.filter((e) => e.name === "link" && /stylesheet/i.test(e.attrs.rel || ""))) {
    let u;
    try {
      u = new URL((l.attrs.href || "").trim());
    } catch {
      u = null;
    }
    if (!u || u.hostname !== "fonts.googleapis.com") {
      warn(`Google Fonts 以外の stylesheet を読み込んでいます: ${l.attrs.href}`);
      continue;
    }
    const bad = u.searchParams.getAll("family").map((f) => f.split(":")[0]).filter((f) => !FONT_FAMILIES.includes(f));
    if (bad.length) warn(`許可していないフォントを読み込んでいます: ${bad.join(", ")}。許可しているのは ${FONT_FAMILIES.join(", ")} です。`);
  }

  // ───────────────────────── 12. トークンの対比と余白トークン ─────────────────────────
  const REQUIRED = ["ground", "panel", "ink", "muted", "line", "accent", "accent-ink", "accent-soft", "row", "ok", "warn", "stop", "code-bg"];
  const lightMap = Object.create(null);
  const darkMap = Object.create(null);
  let darkBlockFound = false;
  for (const r of mainRules) {
    if (r.atRule) continue;
    const sels = splitSelectors(r.selector);
    const asLight = sels.every(isLightSel) && r.path.length === 0;
    // ダークのブロックは、:root[data-theme="dark"] か html[data-theme="dark"]。@media not print の中にあってもよい。@media print の中は印刷用なので数えない
    const asDark = sels.every((s) => DARK_SEL.test(s)) && !r.path.some((p) => /^@media\s+print\b/i.test(p));
    if (!asLight && !asDark) continue;
    if (asDark) darkBlockFound = true;
    for (const d of r.body.matchAll(/--([\w-]+)\s*:\s*([^;]+)/g)) (asLight ? lightMap : darkMap)[d[1]] = d[2].trim();
  }
  const missingLight = REQUIRED.filter((n) => lightMap[n] === undefined);
  if (missingLight.length) error(`ライトのトークンが <style> の :root にありません: ${missingLight.map((n) => `--${n}`).join(", ")}`);
  if (!darkBlockFound) error('ダークのトークン(:root[data-theme="dark"] のブロック)がありません。');
  // ダークは、ライトの値をダークの値で上書きして評価する
  const themes = [["ライト", lightMap]];
  if (darkBlockFound) themes.push(["ダーク", { ...lightMap, ...darkMap }]);
  const PAIRS = [
    // 文字として読ませる色と、その背景。ライトとダークの両方で 4.5:1 を下回ると ERROR
    ["ink", ["ground", "panel", "row", "accent-soft"], "error"],
    ["muted", ["ground", "panel", "row", "accent-soft"], "error"],
    ["accent", ["panel", "ground"], "error"],
    ["accent-ink", ["accent", "ok", "warn", "stop"], "error"],
    // 実際に文字として使う組み合わせ(補助。4.5:1 を下回っても WARN)
    ["accent", ["accent-soft"], "warn"],
    ["ok", ["panel", "ground", "row"], "warn"],
    ["warn", ["panel", "ground", "row"], "warn"],
    ["stop", ["panel", "ground", "row"], "warn"],
    ["ink", ["code-bg"], "warn"],
    ["muted", ["code-bg"], "warn"],
  ];
  const unreadable = new Set();
  for (const [themeName, map] of themes) {
    for (const [fg, bgs, level] of PAIRS) {
      const fgc = resolveColor(map, fg);
      if (fgc === undefined) continue;
      if (fgc === null) {
        unreadable.add(fg);
        continue;
      }
      const low = [];
      for (const bg of bgs) {
        const bgc = resolveColor(map, bg);
        if (bgc === undefined) continue;
        if (bgc === null) {
          unreadable.add(bg);
          continue;
        }
        const ratio = contrast(fgc, bgc);
        if (ratio < 4.5 - 1e-9) low.push(`--${bg}(${hexOf(bgc)})の上で ${ratio.toFixed(2)}:1`);
      }
      if (low.length) {
        const msg = `${themeName}の --${fg}(${hexOf(fgc)})が基準の 4.5:1 を下回っています: ${low.join("、")}`;
        level === "error" ? error(msg) : warn(msg);
      }
    }
  }
  if (unreadable.size) warn(`色の値を読めないトークンがあります: ${[...unreadable].map((n) => `--${n}`).join(", ")}。#rgb・#rrggbb・rgb() で書きます。`);
  const lightGround = resolveColor(lightMap, "ground");
  if (lightGround && hslLightness(lightGround) < 97) warn(`ライトの --ground(${hexOf(lightGround)})の明度が 97% 未満です。白に近い色にします。`);
  const fixedPanel = [["ライト", lightMap, "#ffffff"], ["ダーク", { ...lightMap, ...darkMap }, "#1a2125"]];
  for (const [name, map, want] of fixedPanel) {
    const c = resolveColor(map, "panel");
    if (c && hexOf(c) !== want && (name === "ライト" || darkBlockFound)) warn(`${name}の --panel が ${hexOf(c)} です。チャートの配色は ${want} で検証済みなので、変えたら配色を検証し直します。`);
  }
  const declaredSp = new Set([...mainCss.matchAll(/--sp-(\d)\s*:/g)].map((m) => m[1]));
  const missingSp = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((n) => !declaredSp.has(String(n)));
  if (missingSp.length) warn(`余白のトークンが <style> にありません: ${missingSp.map((n) => `--sp-${n}`).join(", ")}`);

  // ───────────────────────── 13. 切り替え式の案パネル(.variants) ─────────────────────────
  const variantRoots = all.filter((e) => !e.inMock && (hasClass(e, "variants") || "data-variants" in e.attrs));
  variantRoots.forEach((vr, k) => {
    const label = `案パネル(${k + 1} 個目)`;
    if (!("data-variants" in vr.attrs)) error(`${label}に data-variants がありません。切り替えの script は data-variants を持つ要素だけを動かします。`);
    if (!hasClass(vr, "variants")) warn(`${label}に class="variants" がありません。見た目が崩れます。`);
    const d = [...walk(vr)];
    const tabs = d.filter((e) => e.attrs.role === "tab");
    const panels = d.filter((e) => e.attrs.role === "tabpanel");
    if (!d.some((e) => e.attrs.role === "tablist")) error(`${label}に role="tablist" がありません。`);
    if (!tabs.length) {
      error(`${label}に role="tab" のボタンがありません。`);
      return;
    }
    if (tabs.length !== panels.length) error(`${label}のタブ数(${tabs.length})とパネル数(${panels.length})が違います。`);
    if (tabs.some((t) => t.inMock)) error(`${label}の .mock の中に role="tab" があります。切り替えの script がタブとして数えるので、span や div に書き換えます。`);
    for (const t of tabs.filter((t) => !t.inMock)) {
      const tid = t.attrs.id || "(id なし)";
      const c = t.attrs["aria-controls"];
      if (!c) error(`${label}のタブ「${tid}」に aria-controls がありません。`);
      else if (!byId.get(c) || byId.get(c).attrs.role !== "tabpanel") error(`${label}のタブ「${tid}」の aria-controls="${c}" に対応する role="tabpanel" のパネルがありません。`);
    }
    for (const p of panels) {
      const pid = p.attrs.id || "(id なし)";
      const l = p.attrs["aria-labelledby"];
      const t = l ? tabs.find((x) => x.attrs.id === l) : null;
      if (!l) error(`${label}のパネル「${pid}」に aria-labelledby がありません。`);
      else if (!t) error(`${label}のパネル「${pid}」の aria-labelledby="${l}" に対応するタブがありません。`);
      else if (t.attrs["aria-controls"] && t.attrs["aria-controls"] !== p.attrs.id) error(`${label}のパネル「${pid}」の aria-labelledby="${l}" のタブは、別のパネル(${t.attrs["aria-controls"]})を指しています。`);
    }
    const selected = tabs.filter((t) => t.attrs["aria-selected"] === "true").length;
    if (selected !== 1) error(`${label}で aria-selected="true" のタブが ${selected} 個あります。1 個にします。`);
    // 案の数は 3〜5 個。3 個未満と 6 個以上は WARN
    if (tabs.length < 3 || tabs.length > 5) warn(`${label}の案が ${tabs.length} 個です。3〜5 個にします。`);
  });

  // ───────────────────────── 14. 案の画面(.mock)と #mockup-styles ─────────────────────────
  for (const [i, m] of all.filter(isMockEl).entries()) {
    if (!(m.attrs["aria-label"] || "").trim()) warn(`.mock(${m.attrs["data-mock"] ? `data-mock="${m.attrs["data-mock"]}"` : `${i + 1} 番目`})に aria-label がありません(例: 一覧を先に見せる案の画面イメージ)。`);
  }
  const badSelectors = new Set();
  for (const r of mockRules) {
    if (r.atRule) continue;
    for (const sel of splitSelectors(r.selector)) {
      const rest = sel.replace(/^(?::root|html)\[data-theme=["']dark["']\]\s*/, "");
      if (!/^\.mk-[\w-]/.test(rest)) badSelectors.add(sel);
    }
  }
  if (badSelectors.size) warn(`#mockup-styles のセレクタが .mk- で始まっていません: ${list([...badSelectors], 4)}`);

  // 案の CSS が欠けると、案の画面は装飾のない素のテキストになる。本文の class="mk-…" と、案の CSS の対応を見る。
  // 記号は mk- の直後から次の - までで、mk-a も mk-a-name も記号 a。mk-base は共通の規則で、案の記号ではない
  const mkUsed = new Set();
  for (const e of all) for (const c of classesOf(e)) if (/^mk-[A-Za-z0-9_]/.test(c)) mkUsed.add(c.slice(3).match(/^[A-Za-z0-9_]+/)[0]);
  if (mkUsed.size) {
    const mkStyled = new Set();
    for (const r of [...mockRules, ...mainRules]) if (!r.atRule) for (const m of r.selector.matchAll(/\.mk-([A-Za-z0-9_]+)/g)) mkStyled.add(m[1]);
    if (!styleEls.some((e) => e.attrs.id === "mockup-styles") && !mkStyled.size) {
      error('案の CSS(#mockup-styles)がありません。本文は .mk-… の class を使っているので、案の画面が装飾なしで出ます。<style id="mockup-styles"> に案の CSS を足します。');
    } else {
      for (const sym of mkUsed) {
        if (mkStyled.has(sym)) continue;
        if (sym === "base") warn("共通の CSS(.mk-base)がありません。本文は .mk-base を使っているので、レポート側の p・ul・h3 の既定が案の画面に効きます。");
        else warn(`案 ${sym.length === 1 ? sym.toUpperCase() : sym} の CSS がありません。本文は .mk-${sym} の class を使っているので、案 ${sym.length === 1 ? sym.toUpperCase() : sym} の画面が装飾なしで出ます。`);
      }
    }
  }

  // 案の文字色と背景の対比: .mk-<記号> と、ダークに連動する :root[data-theme="dark"] .mk-<記号> に書いた --mk-* を読む。--mk-ink と --mk-muted を --mk-bg の上で見る
  const mkLight = Object.create(null);
  const mkDark = Object.create(null);
  for (const r of mockRules) {
    if (r.atRule) continue;
    for (const sel of splitSelectors(r.selector)) {
      const dm = sel.match(/^(?::root|html)\[data-theme=["']dark["']\]\s+\.mk-([A-Za-z0-9_]+)$/);
      const lm = dm ? null : sel.match(/^\.mk-([A-Za-z0-9_]+)$/);
      const m = dm || lm;
      if (!m) continue;
      const target = dm ? mkDark : mkLight;
      const map = (target[m[1]] ||= Object.create(null));
      for (const d of r.body.matchAll(/--(mk-[\w-]+)\s*:\s*([^;]+)/g)) map[d[1]] = d[2].trim();
    }
  }
  for (const sym of Object.keys(mkLight)) {
    if (sym === "base") continue;
    const light = { ...mkLight.base, ...mkLight[sym] };
    const themes = [["ライト", light]];
    if (mkDark[sym]) themes.push(["ダーク", { ...light, ...mkDark[sym] }]);
    for (const [themeName, map] of themes) {
      const bg = resolveColor(map, "mk-bg");
      if (!bg) continue;
      for (const fg of ["mk-ink", "mk-muted"]) {
        const c = resolveColor(map, fg);
        if (!c) continue;
        const ratio = contrast(c, bg);
        if (ratio < 4.5 - 1e-9) warn(`${themeName}の案 ${sym.length === 1 ? sym.toUpperCase() : sym} の --${fg}(${hexOf(c)})が --mk-bg(${hexOf(bg)})の上で ${ratio.toFixed(2)}:1 です。基準の 4.5:1 以上にします。`);
      }
    }
  }

  // ───────────────────────── 15. 図の数と配置 ─────────────────────────
  const VISUAL_CLASSES = ["fig", "tiles", "dist", "variants", "hbar", "heat", "steps"];
  const isVisual = (e) => VISUAL_CLASSES.some((c) => hasClass(e, c)) || (e.name === "svg" && hasClass(e, "chart")) || "data-variants" in e.attrs;
  // 集計の行に出す図の呼び名
  const visualLabel = (e) => {
    if (hasClass(e, "fig")) return "図の枠";
    if (hasClass(e, "variants") || "data-variants" in e.attrs) return "案パネル";
    if (hasClass(e, "tiles")) return "タイル";
    if (hasClass(e, "heat")) return "評価表";
    if (hasClass(e, "hbar")) return "横棒";
    if (hasClass(e, "dist")) return "内訳バー";
    if (hasClass(e, "steps")) return "手順";
    return "svg";
  };
  // 入れ子の図(.fig の中の .hbar など)は外側の 1 つとして数える。.mock の中は数えない。
  // 行のカードと判断カードは、表の代わりに文を区切って見せる部品なので、表と同じに数える(節の「図も表もない」の判定に使う)
  const countVisuals = (el) => {
    let figs = 0;
    let tables = 0;
    const kinds = new Map();
    const todo = [el];
    while (todo.length) {
      for (const c of todo.pop().children) {
        if (c.inMock) continue;
        if (isVisual(c)) {
          figs++;
          const k = visualLabel(c);
          kinds.set(k, (kinds.get(k) || 0) + 1);
        } else if (c.name === "table" || hasClass(c, "rowcards") || hasClass(c, "decision") || hasClass(c, "asklist")) tables++;
        else todo.push(c);
      }
    }
    return { figs, tables, kinds };
  };
  const rootVisuals = countVisuals(root);
  const figCount = rootVisuals.figs;
  const KIND_ORDER = ["図の枠", "案パネル", "タイル", "評価表", "横棒", "内訳バー", "手順", "svg"];
  const figKinds = KIND_ORDER.filter((k) => rootVisuals.kinds.has(k)).map((k) => `${k} ${rootVisuals.kinds.get(k)}`).join("、");
  if (sectionEls.length >= 3 && figCount < 2) {
    warn(`節が ${sectionEls.length} つあるのに、図・タイル・手順が ${figCount} 個しかありません。2 個以上入れます。`);
  }
  const perSection = sectionEls.map((s) => {
    const v = countVisuals(s);
    let prose = 0;
    let h2 = null;
    let hasRefs = false;
    for (const e of walk(s)) {
      if (e.name === "h2" && !h2) h2 = e;
      if (isRefs(e)) hasRefs = true;
      if ((e.name === "p" || e.name === "li") && !e.ex) prose += zenLen(strip(ownHtml(e)));
    }
    return { id: s.attrs.id || "(id なし)", heading: h2 ? strip(innerOf(h2)) : "", prose, visual: v.figs + v.tables > 0, hasRefs };
  });
  for (const s of perSection) {
    if (s.prose > 300 && !s.visual) warn(`節 ${s.id}${s.heading ? `「${s.heading.slice(0, 20)}」` : ""}の本文が ${Math.round(s.prose)} 字あるのに、図・表・タイル・手順がありません。300 字を超えたら図にします。`);
  }
  const countable = perSection.filter((s) => !s.hasRefs);
  const withoutVisual = countable.filter((s) => !s.visual).length;
  if (sectionEls.length >= 4 && countable.length && withoutVisual / countable.length > 0.5) {
    warn(`図も表もない節が ${countable.length} 節のうち ${withoutVisual} 節あります。半分以下にします。`);
  }
  const noCaption = outsideMock.filter((e) => {
    if (!hasClass(e, "fig")) return false;
    for (const x of walk(e)) if (x.name === "figcaption") return false;
    return true;
  }).length;
  if (noCaption) warn(`図の枠(.fig)に figcaption がありません: ${noCaption} 個。図の主張を 1 文で書きます。`);
  const badCharts = all.filter((e) => e.name === "svg" && hasClass(e, "chart") && (e.attrs.role !== "img" || !(e.attrs["aria-label"] || "").trim()));
  if (badCharts.length) warn(`svg.chart に role="img" と aria-label がありません(${badCharts.length} 個)。`);
  const plainSvgInMock = all.filter((e) => e.name === "svg" && e.inMock && !hasClass(e, "chart") && !(e.parent && e.parent.name === "svg") && !e.attrs.role && e.attrs["aria-hidden"] !== "true");
  if (plainSvgInMock.length) warn(`.mock の中の svg に role も aria-hidden="true" もありません(${plainSvgInMock.length} 個)。`);

  // 表: 標題(caption)を付け、.tablewrap に入れる。.mock の中の表は案の画面なので見ない
  const tablesOut = all.filter((e) => e.name === "table" && !e.inMock);
  const inside = (el, cls) => !!el.parent && underClass(el.parent, cls);
  const noCap = tablesOut.filter((t) => !t.children.some((c) => c.name === "caption")).length;
  if (noCap) warn(`<caption>(表の主張を 1 文)がない表が ${noCap} 個あります。`);
  const noWrap = tablesOut.filter((t) => !inside(t, "tablewrap")).length;
  if (noWrap) warn(`.tablewrap の外にある表が ${noWrap} 個あります。幅 390px でページ全体が横にはみ出すので、表を .tablewrap に入れます。`);
  tablesOut.filter((t) => hasClass(t, "heat")).forEach((t, k) => {
    const label = `評価表(table.heat の ${k + 1} 個目)`;
    // 合計の列や行は塗らない決まりなので、data-l のないセルがあること自体は誤りではない。1 つもないときと、値がおかしいときだけ見る
    const cells = [...walk(t)].filter((x) => x.name === "td");
    const painted = cells.filter((x) => "data-l" in x.attrs);
    if (cells.length && !painted.length) warn(`${label}の td に data-l が 1 つもありません。セルが濃淡で塗られません。`);
    const badL = painted.filter((x) => !/^[1-5]$/.test((x.attrs["data-l"] || "").trim()));
    if (badL.length) warn(`${label}の data-l は 1〜5 の整数にします(${badL.length} 個)。`);
    if (painted.some((x) => !strip(innerOf(x)))) warn(`${label}の data-l のセルに数値の文字がありません。色だけで点数を伝えることになります。`);
  });
  tablesOut.filter((t) => hasClass(t, "stack")).forEach((t, k) => {
    const noLabel = [...walk(t)].filter((x) => x.name === "td" && !(x.attrs["data-label"] || "").trim()).length;
    if (noLabel) warn(`table.stack(${k + 1} 個目)の td に data-label がありません(${noLabel} 個)。幅 600px 未満で、セルの前に出す列の名前が空になります。`);
  });

  // 表の形: セルの長さ・列の数・折り返さないセル。入れ子の表のセルは、内側の表のものとして数える
  const ownTable = (el) => {
    for (let p = el.parent; p; p = p.parent) if (p.name === "table") return p;
    return null;
  };
  const cellText = (c) => strip(innerOf(c)).replace(/\[\d+\]/g, "");
  const longest = (items) => items.reduce((a, b) => (b.len > a.len ? b : a));
  tablesOut.forEach((t, k) => {
    const desc = [...walk(t)];
    const cap = desc.find((x) => x.name === "caption" && ownTable(x) === t);
    const capText = cap ? strip(innerOf(cap)) : "";
    const label = `表(${k + 1} 個目${capText ? `「${capText.slice(0, 16)}${capText.length > 16 ? "…" : ""}」` : ""})`;
    const cells = desc.filter((x) => (x.name === "td" || x.name === "th") && ownTable(x) === t);
    const heat = hasClass(t, "heat");
    // 評価表の数値のセル(data-l)は、数と点を見せるセルなので長さを見ない
    const tds = cells.filter((x) => x.name === "td" && !(heat && "data-l" in x.attrs)).map((x) => ({ el: x, text: cellText(x) }));
    for (const d of tds) d.len = zenLen(d.text);
    // 1 つのセルは全角 50 字まで。列の数に関係なく見る。超えた文は表で見比べられないので、行のカードにする
    const tooLong = tds.filter((d) => d.len > 50);
    if (tooLong.length) {
      warn(`${label}に全角 50 字を超えるセルが ${tooLong.length} 個あります(最長 ${longest(tooLong).len} 字)。1 つのセルは 50 字までにし、長い文の比較は .rowcards に変えます。`);
    }
    // 列が 4 つ以上の表は、列を押し縮めないよう table.wide にする。評価表は数値の列なので、既定の最小幅のままでよい
    let cols = 0;
    for (const tr of desc) {
      if (tr.name !== "tr" || ownTable(tr) !== t) continue;
      let n = 0;
      for (const c of tr.children) if (c.name === "td" || c.name === "th") n += Math.min(Math.max(parseInt(c.attrs.colspan, 10) || 1, 1), 1000);
      cols = Math.max(cols, n);
    }
    if (cols >= 4 && !heat && !hasClass(t, "wide")) {
      warn(`${label}は列が ${cols} つあるのに table.wide ではありません。列が数文字に押し縮められます。table.wide にして横にスクロールさせるか、列を 3 つ以下にします。`);
    }
    // 折り返さないセルは全角 8 字まで。長い語に付けると、その列が広がってほかの列を押し縮める
    const noWrap = tds.filter((d) => {
      const c = d.el;
      return hasClass(c, "nowrap") || hasClass(c, "num") || (hasClass(c, "state") && !hasClass(c, "wrap"));
    });
    const wideNoWrap = noWrap.filter((d) => d.len > 8);
    if (wideNoWrap.length) {
      const top = longest(wideNoWrap);
      warn(`${label}の折り返さないセル(td.nowrap・wrap のない td.state・td.num)に、全角 8 字を超えるものが ${wideNoWrap.length} 個あります(最長 ${top.len} 字: 「${top.text.slice(0, 20)}」)。折り返さない指定は 8 字までの語だけに付けます。`);
    }
    // 見出しのセル(th)は折り返さないので、全角 12 字まで
    const ths = cells.filter((x) => x.name === "th").map((x) => ({ text: cellText(x) }));
    for (const d of ths) d.len = zenLen(d.text);
    const longTh = ths.filter((d) => d.len > 12);
    if (longTh.length) {
      const top = longest(longTh);
      warn(`${label}の見出しのセル(th)に、全角 12 字を超えるものが ${longTh.length} 個あります(最長 ${top.len} 字: 「${top.text.slice(0, 20)}」)。th は折り返さないので、12 字までに縮めます。`);
    }
  });

  // SVG チャート: viewBox の幅は 640、文字は .t か .t-muted か .edge-label、横に動くので .chartscroll で包む。.mock の中の svg は見ない
  const charts = all.filter((e) => e.name === "svg" && hasClass(e, "chart") && !e.inMock);
  const badWidths = [];
  for (const c of charts) {
    const nums = (c.attrs.viewbox || "").trim().split(/[\s,]+/).map(Number);
    if (nums.length !== 4 || nums.some(Number.isNaN)) badWidths.push("viewBox なし");
    else if (nums[2] !== 640) badWidths.push(String(nums[2]));
  }
  if (badWidths.length) warn(`viewBox の幅が 640 でない svg.chart があります(${list(badWidths)})。幅を 640 にそろえます。`);
  // <g class="t"> でまとめて当てた文字は、子の text が受け継ぐので数えない
  const TEXT_CLASSES = ["t", "t-muted", "edge-label"];
  let plainText = 0;
  for (const c of charts) for (const x of walk(c)) if (x.name === "text" && !TEXT_CLASSES.some((k) => underClass(x, k))) plainText++;
  if (plainText) warn(`svg.chart の <text> に class="t"(補助の文字は t t-muted、矢印のラベルは edge-label)がありません(${plainText} 個)。文字の大きさと色が決まりません。`);
  const unwrapped = charts.filter((c) => !inside(c, "chartscroll")).length;
  if (unwrapped) {
    warn(`svg.chart が .chartscroll で包まれていません(${unwrapped} 個)。幅 640px 未満では、図の主張(figcaption)や凡例も一緒に横へ流れます。<div class="chartscroll"> で svg だけを包みます。`);
  }
  // 凡例: 系列(ln-1〜ln-N、c1〜c6)が 2 つ以上ある図には .legend が要る
  for (const f of outsideMock.filter((e) => hasClass(e, "fig"))) {
    const series = new Set();
    let legend = false;
    for (const x of walk(f)) {
      if (hasClass(x, "legend")) legend = true;
      else if (!hasClass(x, "sw") && !inside(x, "legend")) for (const c of classesOf(x)) if (/^(?:ln-\d+|c[1-6])$/.test(c)) series.add(c);
    }
    if (series.size >= 2 && !legend) {
      const cap = [...walk(f)].find((x) => x.name === "figcaption");
      warn(`図に系列が ${series.size} つ(${[...series].join("、")})あるのに、凡例(.legend)がありません${cap ? `: 「${strip(innerOf(cap)).slice(0, 24)}」` : ""}。色の意味を凡例で伝えます。`);
    }
  }

  // ───────────────────────── 16. そのほか ─────────────────────────
  const seen = new Set();
  const dup = new Set();
  for (const e of all) {
    if (!e.attrs.id) continue;
    if (seen.has(e.attrs.id)) dup.add(e.attrs.id);
    seen.add(e.attrs.id);
  }
  if (dup.size) warn(`id が重複しています: ${list([...dup], 6)}`);
  const visibleText = strip(cut(clean, mergeRanges(rangesOf(isRaw))));
  const emoji = [...new Set(visibleText.match(/\p{Emoji_Presentation}|️/gu) || [])];
  if (emoji.length) warn(`絵文字が使われています: ${emoji.join(" ")}`);

  // ───────────────────────── 17. 数字と助数詞の間の折り返し ─────────────────────────
  // 見出し・リード文・タイルのラベル・図のラベルで、「2027 年 4 月」の年の前などが普通の半角スペースだと、そこで折り返す
  const wordsByKind = new Map();
  for (const b of findBreakableSpaces(clean, { all })) {
    if (!wordsByKind.has(b.kind)) wordsByKind.set(b.kind, new Set());
    wordsByKind.get(b.kind).add(b.word);
  }
  for (const [kind, words] of wordsByKind) {
    warn(`${kind} の中に、数字と単位の間が普通の半角スペースの語があります: ${list([...words].map((w) => `「${w}」`), 4)}。そこで折り返すので、スペースを &nbsp; にするか、語のまとまりを <span class="nobr"> で包みます。`);
  }

  // ───────────────────────── 18. 読む時間の目安 ─────────────────────────
  // .meta の「約 N 分」は、本文の字数 ÷ 500 字/分で概算する。本文は、main の中から参考欄・案の画面(.mock)・svg・script・style を除いた字数
  // (表のセルは含み、タグと空白は数えない)。概算なので、ずれが 1 分を超え、かつ 3 割を超えるときだけ WARN にする
  const metaEl = all.find((e) => hasClass(e, "meta") && !e.inMock);
  const statedMin = metaEl ? strip(innerOf(metaEl)).match(/約\s*(\d+)\s*分/) : null;
  if (statedMin) {
    const mainEl = all.find((e) => e.name === "main") || root;
    const skipRanges = mergeRanges(rangesOf((e) => isRaw(e) || e.name === "svg" || isMockEl(e) || isRefs(e)));
    const chars = [...strip(cut(clean, skipRanges, mainEl.openEnd, mainEl.closeStart)).replace(/\s+/g, "")].length;
    const calc = chars / 500;
    const stated = Number(statedMin[1]);
    if (Math.abs(stated - calc) > 1 && Math.abs(stated - calc) > calc * 0.3) {
      warn(`.meta の読む時間(約 ${stated} 分)が本文の字数と合いません: 本文は ${chars} 字で、500 字/分なら約 ${calc.toFixed(1)} 分です。本文は main の中から、参考欄・案の画面(.mock)・svg を除いた字数です。`);
    }
  }

  // ───────────────────────── 19. 判断カード(.decision) ─────────────────────────
  // 判断が要る理由を書かずに発行させないため、欄の欠けと空は ERROR にする。欄の見出し(dt)の文字は中身に数えない
  const DECISION_FIELDS = [
    ["d-situation", "何が起きているか"],
    ["d-reason", "なぜ決める必要があるか"],
    ["d-options", "選ぶと何が起きるか"],
    ["d-pick", "推奨と根拠"],
  ];
  const textWithoutDt = (el) => strip(cut(clean, mergeRanges([...walk(el)].filter((x) => x.name === "dt").map((x) => [x.start, x.end])), el.openEnd, el.closeStart));
  outsideMock.filter((e) => hasClass(e, "decision")).forEach((d, k) => {
    const desc = [...walk(d)];
    const head = desc.find((x) => /^h[2-4]$/.test(x.name));
    const headText = head ? strip(innerOf(head)) : "";
    const label = `判断カード(${k + 1} 枚目${headText ? `「${headText.slice(0, 20)}${headText.length > 20 ? "…" : ""}」` : ""})`;
    const field = (cls) => desc.find((x) => hasClass(x, cls));
    for (const [cls, name] of DECISION_FIELDS) {
      const f = field(cls);
      if (!f) error(`${label}に「${name}」の欄(.${cls})がありません。判断ごとに 4 つの欄を埋めます。`);
      else if (!textWithoutDt(f)) error(`${label}の「${name}」の欄(.${cls})が空です。`);
    }
    const options = field("d-options");
    if (options && textWithoutDt(options)) {
      // 選択肢は、欄の直下の箇条書きの li だけを数える(1 つの選択肢の中の入れ子の箇条書きは、選択肢に数えない)
      const topLevel = (li) => {
        for (let p = li.parent; p && p !== options; p = p.parent) if (p.name === "li") return false;
        return true;
      };
      const items = [...walk(options)].filter((x) => x.name === "li" && topLevel(x) && strip(innerOf(x))).length;
      if (items < 2) error(`${label}の選択肢(.d-options の li)が ${items} つです。2 つ以上にし、選ぶと何が起きるかを 1 つずつ書きます。`);
    }
    const pick = field("d-pick");
    if (pick && textWithoutDt(pick)) {
      for (const [cls, name] of [["d-choice", "推す選択肢の名前"], ["d-basis", "推す根拠"]]) {
        const x = [...walk(pick)].find((y) => hasClass(y, cls));
        if (!x) error(`${label}の「推奨と根拠」の欄に、${name}(.${cls})がありません。`);
        else if (!strip(innerOf(x))) error(`${label}の「推奨と根拠」の欄の、${name}(.${cls})が空です。`);
      }
    }
  });
  // 回答欄: 判断カードの data-answer は、回答を保存する文書の名前になる。重なると 2 枚の回答が 1 つの文書を上書きし合い、
  // 欠けると、その判断だけページの中で答えられない
  const answerNames = new Map();
  outsideMock.filter((e) => hasClass(e, "decision")).forEach((d, k) => {
    const name = d.attrs["data-answer"];
    if (name === undefined) {
      warn(`判断カード(${k + 1} 枚目)に data-answer がありません。回答欄が出ないので、<article class="decision" data-answer="英小文字の名前"> と書きます。`);
    } else if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(name)) {
      error(`判断カード(${k + 1} 枚目)の data-answer「${name}」は使えません。英小文字・数字・ハイフンで、60 字までにします。`);
    } else if (answerNames.has(name)) {
      error(`判断カードの data-answer「${name}」が ${answerNames.get(name)} 枚目と ${k + 1} 枚目で重なっています。回答が上書きし合うので、別の名前にします。`);
    } else answerNames.set(name, k + 1);
  });
  // 選ぶ一覧(.asklist)の行も、同じ回答の置き場に p-<名前> で入る。行の名前の欠け・形・重なりを見る
  const pickNames = new Set();
  for (const ul of outsideMock.filter((e) => hasClass(e, "asklist"))) {
    if (!(ul.attrs["data-options"] || "").split("|").filter((t) => t.trim()).length) error("選ぶ一覧(.asklist)に data-options がありません。選択肢を | で区切って書きます(例: data-options=\"付け直す|要らない\")。");
    for (const li of [...walk(ul)].filter((x) => x.name === "li" && x.parent === ul)) {
      const name = li.attrs["data-answer"];
      if (name === undefined || !/^[a-z0-9][a-z0-9-]{0,59}$/.test(name)) error(`選ぶ一覧(.asklist)の行の data-answer「${name ?? ""}」は使えません。英小文字・数字・ハイフンで、60 字までにします。`);
      else if (pickNames.has(name)) error(`選ぶ一覧(.asklist)の行の data-answer「${name}」が重なっています。回答が上書きし合うので、別の名前にします。`);
      else pickNames.add(name);
    }
  }
  // 「次に判断が要る点」の節(id が s-next か、kicker に「判断が要る」とある節)は、判断カードで書く。その節が無い報告書(調査型・進捗型)は見ない
  for (const s of sectionEls) {
    const isNext = s.attrs.id === "s-next" || s.children.some((c) => hasClass(c, "kicker") && /判断が要る/.test(strip(innerOf(c))));
    if (!isNext) continue;
    let hasDecision = false;
    for (const x of walk(s)) {
      if (hasClass(x, "decision")) {
        hasDecision = true;
        break;
      }
    }
    if (!hasDecision) {
      warn(`「次に判断が要る点」の節(${s.attrs.id || "id なし"})に判断カード(.decision)がありません。判断ごとに、何が起きているか・なぜ決める必要があるか・選ぶと何が起きるか・推奨と根拠の 4 つの欄を持つカードにします。`);
    }
  }

  // ───────────────────────── 20. 読み手が知らない呼び名 ─────────────────────────
  // 見出し・目次・表・カードに、記号と番号の組(A1・P-001)と言い換えの表の語が残っていないかを見る。
  // 読み手が最初に拾い読みする場所に絞る。参考欄・コード・案の画面(.mock)・svg は見ない。
  // 番号での呼び方(案 A・前提 3)は、Claude Code が付けた番号で物事を呼ばない決まりなので、下で本文と図の文字まで広げて見る
  const wordPlace = (e) => {
    if (e.name === "h1" || e.name === "h2" || e.name === "h3") return e.name;
    if (hasClass(e, "toc")) return "目次";
    if (e.name === "caption" || e.name === "td" || e.name === "th") return "表";
    if (hasClass(e, "verdict")) return "結論カード";
    if (hasClass(e, "decision")) return "判断カード";
    if (hasClass(e, "rowcards")) return "行のカード";
    return null;
  };
  const wordCut = mergeRanges(rangesOf((e) => isRaw(e) || isMockEl(e) || isRefs(e) || e.name === "pre" || e.name === "code" || e.name === "svg"));
  const words = replacements();
  const symbolHits = new Map();
  const citeHits = new Map();
  const wordHits = new Map();
  const note = (map, key, place) => {
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(place);
  };
  let wordCovered = 0; // ここまでは、外側の要素がまとめて見た範囲
  for (const e of all) {
    if (e.ex || e.start < wordCovered) continue;
    const place = wordPlace(e);
    if (!place) continue;
    wordCovered = e.end;
    // タグの跡は改行にして、隣の要素の文字とつなげない(目次の「4 案」と次の「4 案を…」から「案 4」を作らない。番号の形は改行をまたがない)
    const text = decode(cut(clean, wordCut, e.openEnd, e.closeStart).replace(/<[^<>]+>/g, "\n"));
    for (const h of findSymbolNumbers(text)) note(symbolHits, h.text, place);
    // 長い片仮名の語の一部(プレーンの「レーン」)と、長い語に含まれる短い語(采配に落とす の 采配)は拾わない
    for (const w of findReplacementWords(text, words)) note(wordHits, w.word, place);
  }
  // 番号での呼び方: 参考欄・コード・案の画面(.mock)・script・style を除く、すべての文字(本文・リード文・図の主張と注記・
  // 横棒のラベル・svg の文字)を見る。タグとタグの間の文字ごとに探す(タグをまたいだ語はつなげない。上の改行と同じ扱い)。
  // 場所は、いちばん外側の名前の付いた場所で示す(結論カードの中の h3 は結論カード)。親は子より前に並ぶので、1 回の走査で決まる
  const ownCitePlace = (e) => {
    const p = wordPlace(e);
    if (p) return p;
    if (e.name === "figcaption") return "図の主張";
    if (e.name === "text" || e.name === "svg") return "図の文字";
    if (hasClass(e, "lede")) return "リード文";
    if (hasClass(e, "callout")) return "囲み";
    if (hasClass(e, "fig-note")) return "図の注記";
    if (hasClass(e, "hbar-label")) return "横棒のラベル";
    return null;
  };
  root.citePlace = "本文";
  root.citeSkip = false;
  for (const e of all) {
    const parent = e.parent;
    e.citeSkip = parent.citeSkip || e.ex || e.name === "code";
    e.citePlace = parent.citePlace !== "本文" ? parent.citePlace : ownCitePlace(e) || "本文";
  }
  for (const e of [root, ...all]) {
    if (e.citeSkip || RAW.has(e.name)) continue;
    let pos = e.openEnd;
    const runs = [];
    for (const c of e.children) {
      if (c.start > pos) runs.push([pos, c.start]);
      pos = Math.max(pos, c.end);
    }
    if (e.closeStart > pos) runs.push([pos, e.closeStart]);
    for (const [a, b] of runs) {
      const text = decode(clean.slice(a, b));
      for (const h of findNumberedCitations(text)) note(citeHits, h.text, e.citePlace);
    }
  }
  const hitList = (map, extra = () => "") => list([...map].map(([k, places]) => `「${k}」(${[...places].join("・")}${extra(k)})`), 5);
  if (symbolHits.size) warn(`見出し・目次・表・カードに、記号と番号の組があります: ${hitList(symbolHits)}。読み手は番号が何を指すかを知らないので、指すものの中身を書きます。`);
  if (citeHits.size) warn(`番号で呼んでいる語があります: ${hitList(citeHits)}。案や前提は、番号ではなく名前か中身で書きます。`);
  if (wordHits.size) {
    const to = new Map(words.map((w) => [w.word, w.replacement]));
    warn(`見出し・目次・表・カードに、内輪の語があります: ${hitList(wordHits, (k) => `、→ ${to.get(k)}`)}。rules/japanese.md の言い換えの表のとおりに書き換えます。`);
  }
  return { errors, warns, sections: sectionEls.length, refs: defined.size, figs: figCount, figKinds, tables: tablesOut.length };
}

// 言い換えの表は、rules/japanese.md(このファイルから ../../../rules/)か、HTML_REPORT_WORDS_FILE の場所から 1 回だけ読む。
// 検査だけを別の場所へコピーしたときは読めないので、言い換えの表の検査だけを省き、記号と番号の検査は続ける
let replacementsCache = null;
function replacements() {
  if (replacementsCache) return replacementsCache;
  const file = process.env.HTML_REPORT_WORDS_FILE || fileURLToPath(new URL("../../../rules/japanese.md", import.meta.url));
  let text = "";
  try {
    text = readFileSync(file, "utf8");
  } catch {
    text = "";
  }
  replacementsCache = loadReplacements(text);
  return replacementsCache;
}

// ───────────────────────── 実行 ─────────────────────────
// 直接実行したときだけ検査を走らせる(import したときは何もしない)。symlink 越しの実行でも同じファイルと見なす
function isMain() {
  const arg = process.argv[1];
  if (!arg) return false;
  try {
    return realpathSync(arg) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return /check_report\.mjs$/.test(arg);
  }
}

function main() {
  const file = process.argv[2];
  if (!file) {
    console.error("使い方: node check_report.mjs <report.html>");
    process.exitCode = 2;
    return;
  }
  let source = null;
  try {
    source = readFileSync(file, "utf8");
  } catch {
    console.error(`ファイルを読めません: ${file}`);
    process.exitCode = 2;
  }
  if (source === null) return;
  try {
    const r = check(source);
    for (const e of r.errors) console.log(`ERROR  ${e}`);
    for (const w of r.warns) console.log(`WARN   ${w}`);
    // 図の件数には内訳を付ける(表は図と別に数える)
    const figs = `図 ${r.figs} 件${r.figKinds ? `(${r.figKinds})` : ""}`;
    console.log(`\n${file}: ERROR ${r.errors.length} 件 / WARN ${r.warns.length} 件 / 節 ${r.sections} / 出典 ${r.refs} 件 / ${figs} / 表 ${r.tables} 件`);
    process.exitCode = r.errors.length ? 1 : 0;
  } catch (e) {
    console.error(`検査できません: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 2;
  }
}

if (isMain()) main();
