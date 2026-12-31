// 設計書と仕様で後に回した作業の送り先を調べる純粋関数。
// 送り先の書き方は npm run check:docs が、送り先の Issue の状態と本文は npm run check:deferred が確認する。
import { linesOutsideFences } from './check-docs-refs.mjs';
import { sectionsPerLine } from './check-retired.mjs';

export const isDesignOrSpec = (path) => /^docs\/to-be\/(design\.md|spec\/)/.test(path);

// 送り先。「T6-1（リリースの仕組み、#36）」「#36」と、番号のない「別のタスク」など
const TASK = '(?:T\\d+-\\d+|[UD]-\\d+)(?:（(?:[^（）]|（[^（）]*）)*）)?';
const DEST = `(?:${TASK}|(?:Issue )?#\\d+|(?:別|ほか|他|後|次)の\\s?(?:タスク|Issue))`;
const SEPARATOR = '(?:、|または|もしくは|か、?|と、?|や|\\s)+';
// 後に回した作業とみなす書き方。送り先のすぐ後に「で」と次の動詞が続くもの。
// 「で確認する」は実機確認へ送る書き方で、PR の本文の確認（checkU2Handoff）が見るので入れない
const VERB = '(決め|作[るりっ]|対応[すし]|実装[すし]|直[すし]|足[すし]|反映[すし]|扱[ういっ])';
// 済んだこと（決めた、作っている）と、ほかの文書やタスクの説明（決めるとしている、作ると決めた）は除く
const NOT_DEFERRED = '(?!た|て(?:い|あ)る|る?と(?:し|決|定))';
const DEFERRED = new RegExp(
  `(${DEST}(?:${SEPARATOR}${DEST})*)(?:\\s?の(?:どちらか|いずれか|どれか))?\\s?で${VERB}${NOT_DEFERRED}`,
  'g',
);
const HANDOFF_HEADING = /後のタスクに渡すこと/;

// 文の並びの中で、位置 start から end までを含む文を返す
function sentenceAt(line, start, end) {
  const from = Math.max(line.lastIndexOf('。', start - 1), line.lastIndexOf('|', start - 1)) + 1;
  const to = line.slice(end).search(/[。|]/);
  return line.slice(from, to < 0 ? undefined : end + to).trim();
}

// 送り先の並びを1つずつに分ける。番号がなければ issue は null
function destinations(text) {
  return [...text.matchAll(new RegExp(DEST, 'g'))].map(([label]) => {
    const n = /#(\d+)/.exec(label);
    return { label, issue: n ? +n[1] : null };
  });
}

// 後に回した作業を { line, sections, text, decide, table, dests } で返す。
// 「後のタスクに渡すこと」の節の表は、行ごとに最後のセルを送り先とみなす
function findDeferred(text) {
  const out = [];
  const lines = linesOutsideFences(text);
  const sections = sectionsPerLine(text.replace(/\r\n/g, '\n').split('\n'));
  let handoff = false;
  lines.forEach((raw, i) => {
    if (raw === null) return;
    if (/^#{1,6}\s/.test(raw)) {
      handoff = HANDOFF_HEADING.test(raw);
      return;
    }
    const at = { line: i + 1, sections: sections[i].filter((n) => n !== null) };
    const line = raw.replace(/`[^`]*`/g, (s) => ' '.repeat(s.length));
    if (handoff && line.startsWith('|')) {
      const end = line.replace(/\|?\s*$/, '').length;
      const start = line.lastIndexOf('|', end - 1) + 1;
      const dests = destinations(line.slice(start, end));
      if (dests.length > 0) {
        out.push({ ...at, text: raw.slice(start, end).trim(), decide: false, table: true, dests });
      }
      return;
    }
    for (const m of line.matchAll(DEFERRED)) {
      out.push({
        ...at,
        text: sentenceAt(raw, m.index, m.index + m[0].length),
        decide: m[2] === '決め',
        table: false,
        dests: destinations(m[1]),
      });
    }
  });
  return out;
}

const badTarget = ({ dests, table }) =>
  dests.some((d) => d.issue === null) || (!table && dests.length > 1);

const targetViolation = (d) => ({
  line: d.line,
  rule: 'deferred-target',
  message: `後に回した作業の送り先が、Issue の番号で1つに決まっていない: 「${d.text}」。「T6-1（リリースの仕組み、#36）で決める」の形で書く`,
});

// 送り先が1つに決まっていないか、Issue の番号がない文と表の行（表は、分担する Issue を並べてよい）
export function checkDeferredTargets(text) {
  return findDeferred(text).filter(badTarget).map(targetViolation);
}

const DOC_NAMES = { 設計書: 'docs/to-be/design.md', 受け渡しの文書: 'docs/to-be/delivery-flow.md' };
const DOC_OR_SECTION = new RegExp(
  `(${Object.keys(DOC_NAMES).join('|')})|((?:[\\w.-]+/)*[\\w-]+\\.md)|§(\\d+(?:\\.\\d+)*)(?:〜§?(\\d+(?:\\.\\d+)*))?`,
  'g',
);

// 番号 num が、from〜to の範囲（to がなければ from だけ）にあるか。範囲は、最後の数だけが違うものを読む
function inRange(num, from, to) {
  if (num === from) return true;
  if (to === undefined) return false;
  const split = (s) => [s.slice(0, s.lastIndexOf('.') + 1), +s.slice(s.lastIndexOf('.') + 1)];
  const [n, a, b] = [num, from, to].map(split);
  return n[0] === a[0] && a[0] === b[0] && a[1] <= n[1] && n[1] <= b[1];
}

// Issue の本文が、文書 file の節（sections のどれか。上の階層の節を含む）を引いているか。
// 番号のない節にある作業は、文書を引いていればよい
function citesSection(body, file, sections) {
  return body.split('\n').some((line) => {
    let current = null;
    for (const m of line.matchAll(DOC_OR_SECTION)) {
      if (m[1] || m[2]) {
        current = DOC_NAMES[m[1]] ?? m[2];
        if (`/${file}`.endsWith(`/${current}`) && sections.length === 0) return true;
      } else if (current && `/${file}`.endsWith(`/${current}`)) {
        if (sections.some((n) => inRange(n, m[3], m[4]))) return true;
      }
    }
    return false;
  });
}

const FETCH_AT_ONCE = 8;

// 番号の並びを、同時に8件までで取得する（番号 -> { state, body }）
async function fetchAll(numbers, fetchIssue) {
  const out = new Map();
  for (let i = 0; i < numbers.length; i += FETCH_AT_ONCE) {
    const part = numbers.slice(i, i + FETCH_AT_ONCE);
    const got = await Promise.all(part.map((n) => fetchIssue(n)));
    part.forEach((n, k) => out.set(n, got[k]));
  }
  return out;
}

// docs は { file, text }[]、fetchIssue は番号から { state, body } を返す非同期の関数（失敗はそのまま投げる）。
// 閉じた Issue を指す「で決める」（番号がなくて調べられないものを含む）と、
// 開いている送り先の Issue の本文が、作業を書いた節を引いていないもの（設計書と仕様だけ）を返す
export async function listDeferredProblems(docs, fetchIssue) {
  const out = [];
  const found = docs.map(({ file, text }) => ({ file, deferred: findDeferred(text) }));
  const numbers = found.flatMap((f) => f.deferred.flatMap((d) => d.dests.map((x) => x.issue)));
  const issues = await fetchAll([...new Set(numbers.filter((n) => n !== null))], fetchIssue);
  for (const { file, deferred } of found) {
    const inScope = isDesignOrSpec(file);
    for (const d of deferred) {
      // 設計書と仕様の番号の欠けは、npm run check:docs が違反にする
      if (!inScope && d.decide && badTarget(d)) out.push({ file, ...targetViolation(d) });
      for (const { label, issue } of d.dests) {
        if (issue === null) continue;
        const { state, body } = issues.get(issue);
        const at = { file, line: d.line };
        if (d.decide && state === 'closed') {
          out.push({
            ...at,
            rule: 'deferred-closed',
            message: `決める先の #${issue} は閉じている（「${label}」）。決めた内容を書き戻す`,
          });
        } else if (inScope && state === 'open' && !citesSection(body, file, d.sections)) {
          const where = d.sections.length > 0 ? ` §${d.sections.at(-1)}` : '';
          out.push({
            ...at,
            rule: 'deferred-not-in-issue',
            message: `送り先の #${issue} の本文が、作業を書いた節（${file}${where}）を引いていない（「${d.text}」）。Issue の本文に、作業と節を書く`,
          });
        }
      }
    }
  }
  return out;
}
