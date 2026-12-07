// html-report の補助: 見出し・リード文・数字タイル・図のラベルの中の「数字 + 半角スペース + 助数詞」を、折り返さない形にする。
//
//   import { applyNbsp } from "${CLAUDE_SKILL_DIR}/scripts/nbsp.mjs";
//   const fixed = applyNbsp(html);
//
// 対象は check_report.mjs の WARN と同じ要素のテキストだけ: h1・h2・h3・.lede・.tile .l・.hbar-label・figcaption。
// タグの属性、svg、code、pre、script、style、.mock(data-mock)、.nobr の中、HTML コメントは触らない。
// 助数詞の一覧と、対象の見つけ方は check_report.mjs の findBreakableSpaces と同じものを使う(検査と書き換えが食い違わない)。
//
// 既定ではスペースを &nbsp;(文字参照)にする。U+00A0 の文字そのものにしたいときは applyNbsp(html, { literal: true })。
// 2 回かけても結果は同じ。check_report.mjs は、このファイルと同じ scripts/ のものを読む。
import { findBreakableSpaces } from "./check_report.mjs";

export function applyNbsp(html, { literal = false } = {}) {
  const hits = findBreakableSpaces(html)
    .map((h) => h.index)
    .filter((i) => html[i] === " ")
    .sort((a, b) => a - b);
  if (!hits.length) return html;
  const replacement = literal ? "\u00a0" : "&nbsp;";
  let out = "";
  let pos = 0;
  for (let k = 0; k < hits.length; ) {
    // 続くスペースは 1 つの nbsp にまとめる(HTML では 2 つ続いても 1 つ分に畳まれる)
    let end = k;
    while (end + 1 < hits.length && hits[end + 1] === hits[end] + 1) end++;
    out += html.slice(pos, hits[k]) + replacement;
    pos = hits[end] + 1;
    k = end + 1;
  }
  return out + html.slice(pos);
}
