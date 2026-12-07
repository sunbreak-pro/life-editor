// 読み手が知らない呼び名を見つける決まり。言い換えの表の読み方と、記号と番号の組・番号での呼び方の形をここ 1 か所に置く。
// html-report の発行前の検査(check_report.mjs)と、リポジトリの古さの検査(check-freshness.mjs)の両方が読むので、
// 決まりはここだけに置いて食い違わないようにする。
// どこへコピーしても import だけで動くよう、ほかのモジュールに頼らない。

// 記号と番号の形をしていても、読み手が中身を知っている名前(規格・紙の大きさ・ストレージ・統計の分位・四半期・
// 見出しの段・単位や製品の型番)。「大文字 1 字 + 番号」は報告書の中で付けた番号(A1・B2)と同じ形なので、
// 知られた語だけを 1 つずつ書き、同じ形の知らない語(H7・M3・N2・Q5)は拾う
export const ALLOWED_SYMBOLS = new Set([
  "UTF-8", "UTF-16", "UTF-32", "SHA-1", "SHA-256", "SHA-384", "SHA-512", "SHA256",
  "A3", "A4", "A5", "B4", "B5",
  "S3", "R2", "EC2",
  "P50", "P90", "P95", "P99",
  "Q1", "Q2", "Q3", "Q4",
  "H1", "H2", "H3", "H4", "H5", "H6",
  "CO2", "MP3", "MP4", "CSS3", "ES5", "ES6", "ARM64", "GPT-4", "G20", "SQL-92", "M2", "H100", "N1",
]);

// 番号の幅が決まらない語は、形で許す: 年度(FY26・FY2026)、ISO の規格(ISO-8601)、ECMAScript の版(ES2022)、
// # の無い 6 桁の 16 進の色(FF0000)
const ALLOWED_SHAPES = [/^FY\d{2,4}$/, /^ISO-?\d+$/, /^ES20\d\d$/, /^[0-9A-F]{6}$/];

// 画像の格子の名前(visual-inspect の crop.mjs の --cell A1)。そのフォルダの中のファイルだけで許す(報告書の A1 は拾う)
const GRID_NAME = /^[A-F][1-6]$/;
const GRID_HOME = /(?:^|[\\/])visual-inspect(?:[\\/]|$)/;

// 大文字 1〜3 字 + 番号(A1・P-001・R1-16・D-20260806-03)。英字・数字・ハイフン・# の続きの一部(UTF-8 の TF-8、#A1、x-A1)は拾わない
const SYMBOL_RE = /(?<![A-Za-z0-9_#.-])[A-Z]{1,3}-?\d+(?:-\d+)*(?![A-Za-z0-9_]|-\d|\.\d)/g;

// 番号での呼び方(前提 3・設計原則 2・Phase 2・案 A)。「前提 3 つ」のように数を言う形は拾わない
const COUNT_AFTER = "(?:つ|件|個|点|本|回|人|日|年|月|週|分|秒|時間|字|行|列|段|枚|か月|か所|割|倍|項目|ファイル|%)";
const SPACE = "[ \\u00a0\\u3000]*";
const CITATION_RE = new RegExp(
  `(?:(?:設計)?原則|前提|仮定|論点|決定|案)${SPACE}(?:\\d+(?![\\d.,])(?!${SPACE}${COUNT_AFTER})|[A-Z](?![A-Za-z0-9]))` +
    `|(?<![A-Za-z])(?:Phase|Step)${SPACE}\\d+(?![\\d.,])(?!${SPACE}${COUNT_AFTER})`,
  "g",
);

const normalizeSpace = (s) => s.replace(/[ 　 ]+/g, " ").trim();

// 記号と番号の組を返す: { text, index }[]。path を渡すと、置き場所で許す形(画像の格子の名前)を除く
export function findSymbolNumbers(text, { path = "" } = {}) {
  if (typeof text !== "string" || !text) return [];
  const gridOk = GRID_HOME.test(path || "");
  const found = [];
  for (const m of text.matchAll(SYMBOL_RE)) {
    // 許すかどうかは、最初の「記号 + 番号」で決める(Q4-2026 は Q4 で、R1-16 は R1 で判定する)
    const head = m[0].match(/^[A-Z]{1,3}-?\d+/)[0];
    if (ALLOWED_SYMBOLS.has(head) || ALLOWED_SHAPES.some((re) => re.test(head))) continue;
    if (gridOk && GRID_NAME.test(head)) continue;
    found.push({ text: m[0], index: m.index });
  }
  return found;
}

// 番号での呼び方を返す: { text, index }[]
export function findNumberedCitations(text) {
  if (typeof text !== "string" || !text) return [];
  return [...text.matchAll(CITATION_RE)].map((m) => ({ text: normalizeSpace(m[0]), index: m.index }));
}

// GitHub の PR と Issue の番号(PR #41・#41)。読み手は番号だけでは何の作業かを知らないので、題を添えた番号だけを許す。
// 英字が続くもの(#1a2b3c)と 0 で始まるもの(#008300)は色コードなので拾わない。番号は 1 から振られるため
const ISSUE_NUMBER_RE = /#[1-9]\d*(?![\w])/g;
// 数字だけの 6 桁と 8 桁も色コード(#123456・#12345678)。3 桁と 4 桁は PR の番号と見分けられないので拾う
const DIGIT_COLOR_RE = /^#(?:\d{6}|\d{8})$/;
// 「PR #41」「Issue#41」は、語ごと 1 つの番号として示す
const NUMBER_KIND_BEFORE = /\b(?:PR|Issue)[  ]?$/;
// 英数字・&・# の続き(owner/repo#41・&#39;・C#7・##1)は、番号の呼び方ではないか、置き場を言葉で示している
const NUMBER_JOINED_BEFORE = /[&\w#]$/;
// リンクの先([概要](#1-概要)・<a href="#3">)の # は節の場所の印。文中の (#41) は PR の番号の書き方なので、( だけでは外さない
const LINK_TARGET_BEFORE = /(?:\]\(|href=["'])$/;
// 題は番号の直後の「」か（）に書く(#85（全体確認を 2 本同時に回す）)。太字の印(**#41**「題」)は間に挟まってよい。
// 状態だけのかっこ(#187（完了済み）)も通すのは、機械では題と状態を見分けられず、題を前に書く形(デモ版 #187（完了済み）)を誤報にしないため
const TITLE_AFTER = /^[*_]*[  ]*[「『（(]/;
// 題を先に書いてかっこに番号を入れる形(「題」（PR #41）)
const TITLE_BEFORE = /」[  ]*[（(][  ]*(?:(?:PR|Issue)[  ]?)?$/;
// インラインコードは見本の字面(番号だけの `#12` は書きません)、URL の # は場所の印なので、中の番号は拾わない。
// URL は ASCII の字までとする。日本語の文に続けて書いた URL が、後ろの文の番号(https://x/y#12。#13 の #13)まで飲み込まないため
const NUMBER_SKIP_SPANS = /`[^`]*`|https?:\/\/(?:(?![)>\]])[!-~])+/g;

// 題を添えていない PR・Issue の番号を返す: { text, index }[]
export function findUntitledNumbers(text) {
  if (typeof text !== "string" || !text) return [];
  const skip = [...text.matchAll(NUMBER_SKIP_SPANS)].map((m) => [m.index, m.index + m[0].length]);
  const found = [];
  for (const m of text.matchAll(ISSUE_NUMBER_RE)) {
    if (skip.some(([a, b]) => m.index >= a && m.index < b)) continue;
    if (DIGIT_COLOR_RE.test(m[0])) continue;
    const before = text.slice(0, m.index);
    if (LINK_TARGET_BEFORE.test(before)) continue;
    const kind = before.match(NUMBER_KIND_BEFORE);
    if (!kind && NUMBER_JOINED_BEFORE.test(before)) continue;
    if (TITLE_AFTER.test(text.slice(m.index + m[0].length)) || TITLE_BEFORE.test(before)) continue;
    const head = kind ? kind[0] : "";
    found.push({ text: normalizeSpace(head + m[0]), index: m.index - head.length });
  }
  return found;
}

// 見出しの行から、その節の本文の行を返す(次の同じ深さ以上の見出しまで)。見出しが無ければ null
function sectionOf(lines, titleRe) {
  let start = -1;
  let level = 0;
  const out = [];
  let fence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(?:```|~~~)/.test(line)) fence = !fence;
    const h = fence ? null : line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (start < 0) {
      if (h && titleRe.test(h[2])) {
        start = i;
        level = h[1].length;
      }
      continue;
    }
    if (h && h[1].length <= level) break;
    out.push(line);
  }
  return start < 0 ? null : out;
}

// 新しい形: 「内輪の語の言い換え」のような見出しの下の 2 列の表。1 列目はバッククォートで囲んだ語(1 つのセルに複数あってもよい)
function fromTable(lines) {
  const out = [];
  for (const line of lines) {
    if (!/^\s*\|/.test(line)) continue;
    const cells = line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
    if (cells.length < 2) continue;
    const words = [...cells[0].matchAll(/`([^`]+)`/g)].map((m) => m[1].trim()).filter(Boolean);
    const replacement = cells[1].replace(/`/g, "").trim();
    for (const word of words) out.push({ word, replacement });
  }
  return out;
}

// 古い形: 「読み手が知らない呼び名を出さない」の節の 1 行に「語 → 言い換え / 語 → 言い換え」が並ぶ
function fromArrows(lines) {
  const out = [];
  for (const raw of lines) {
    if (!raw.includes("→")) continue;
    let line = raw.replace(/^\s*(?:[-*+]|\d+\.)\s+/, "");
    const colon = line.search(/[:：]\s*/);
    if (colon >= 0 && colon < line.indexOf("→")) line = line.slice(colon + 1);
    const end = line.indexOf("。");
    if (end >= 0) line = line.slice(0, end);
    for (const piece of line.split(/\s+[/／]\s+/)) {
      const at = piece.indexOf("→");
      if (at < 0) continue;
      const word = piece.slice(0, at).replace(/[`「」]/g, "").trim();
      const replacement = piece.slice(at + 1).replace(/[`「」]/g, "").trim();
      if (word && replacement) out.push({ word, replacement });
    }
  }
  return out;
}

// rules/japanese.md の本文から、言い換えの表を読む: { word, replacement }[]。
// 表の節があればそれを、なければ古い形の行を読む。どちらも無いときと、文書が空のときは空の配列を返す
export function loadReplacements(japaneseMdText) {
  if (typeof japaneseMdText !== "string" || !japaneseMdText.trim()) return [];
  const lines = japaneseMdText.replace(/\r\n?/g, "\n").split("\n");
  const tableSection = sectionOf(lines, /言い換え/);
  let pairs = tableSection ? fromTable(tableSection) : [];
  if (!pairs.length) {
    const old = sectionOf(lines, /読み手が知らない呼び名/);
    pairs = old ? fromArrows(old) : [];
  }
  const seen = new Set();
  return pairs.filter((p) => !seen.has(p.word) && seen.add(p.word));
}

// 片仮名の語(レーン)が、長い片仮名の語の一部(プレーン・パーティアル)に当たらないよう、前後の字を見る
const KATAKANA = /[ァ-ヺー]/;

function occurrences(text, word) {
  const out = [];
  const edgeStart = KATAKANA.test(word[0]);
  const edgeEnd = KATAKANA.test(word[word.length - 1]);
  for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + 1)) {
    if (edgeStart && i > 0 && KATAKANA.test(text[i - 1])) continue;
    const after = text[i + word.length];
    if (edgeEnd && after && KATAKANA.test(after)) continue;
    out.push([i, i + word.length]);
  }
  return out;
}

// 言い換えの表の語を文から探す: { word, replacement }[](表の順)。
// 長い語に含まれる短い語(采配に落とす の 采配)は、長い語の外にも現れたときだけ返す
export function findReplacementWords(text, replacements) {
  if (typeof text !== "string" || !text || !Array.isArray(replacements)) return [];
  const hits = replacements.map((p) => ({ p, spans: occurrences(text, p.word) })).filter((h) => h.spans.length);
  return hits
    .filter(({ p, spans }) => spans.some(([a, b]) => !hits.some((o) => o.p.word.length > p.word.length && o.spans.some(([c, d]) => c <= a && b <= d))))
    .map((h) => h.p);
}
