// 決め直して使わなくなった言い回しを見つける（npm run check:docs、check:issue の一部）。
// 一覧は scripts/retired-phrases.json。判断は純粋関数で、ファイルの読み込みは check-docs.mjs にある。
const FENCE = /^\s*(```|~~~)/;
const HEADING = /^(#{1,6})\s+(.*)$/;

// 見出しの文字の先頭の節の番号（「4.2 保存」「4.2. 保存」→ 4.2）。なければ null
function sectionNumber(title) {
  const m = /^(\d+(?:\.\d+)*)\.?(?:\s|$)/.exec(title);
  return m ? m[1] : null;
}

// 各行について、その行を含む節の番号の一覧（見出しの階層をたどる）を返す
export function sectionsPerLine(lines) {
  let fence = null;
  const stack = []; // { level, num }
  return lines.map((line) => {
    const f = FENCE.exec(line);
    if (fence) {
      if (f && f[1] === fence) fence = null;
      return stack.map((s) => s.num);
    }
    if (f) {
      fence = f[1];
      return stack.map((s) => s.num);
    }
    const h = HEADING.exec(line);
    if (h) {
      const level = h[1].length;
      while (stack.length > 0 && stack[stack.length - 1].level >= level) stack.pop();
      stack.push({ level, num: sectionNumber(h[2].trim()) });
    }
    return stack.map((s) => s.num);
  });
}

function allowedFile(allow, file) {
  return (allow.files ?? []).some((f) => (f.endsWith('/') ? file.startsWith(f) : file === f));
}

// text の言い回しの違反を返す。origin は { file } か { issue, comment }
export function checkRetired(text, retired, origin) {
  const violations = [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const sections = origin.file !== undefined ? sectionsPerLine(lines) : [];
  for (const entry of retired) {
    const allow = entry.allow ?? {};
    if (origin.file !== undefined && allowedFile(allow, origin.file)) continue;
    if (origin.file === undefined) {
      const list = origin.comment ? allow.comments : allow.issues;
      if ((list ?? []).includes(origin.issue)) continue;
      // commentsBefore: この番号より前からある Issue のコメントは、当時の記録として許す
      if (origin.comment && origin.issue < (allow.commentsBefore ?? 0)) continue;
    }
    const re = new RegExp(entry.pattern, 'g');
    lines.forEach((line, i) => {
      for (const m of line.matchAll(re)) {
        if (origin.file !== undefined) {
          const ok = (allow.sections ?? []).some(
            (s) => s.file === origin.file && sections[i].includes(s.heading),
          );
          if (ok) continue;
        }
        violations.push({
          line: i + 1,
          rule: 'retired',
          message: `使わなくなった言い回し「${m[0]}」（${entry.note}。#${entry.issue} で決め直した）。決めた形に直すか、理由を書く場所なら一覧の許す場所を確認する`,
        });
      }
    });
  }
  return violations.sort((a, b) => a.line - b.line);
}
