/*
 * 시험용: "이 값 안에 민감한 글이 없다"를 우연 일치 없이 본다.
 *
 * JSON.stringify(상태) 전체에 '4111' · '123456' · '123' 같은 숫자 바늘을 걸면, 상태 안의 시각 숫자
 * (밀리초 1796411130000 · ISO 시각의 .123)에 바늘이 우연히 끼어 시험이 가끔 떨어졌다
 * (묶음 #667 vault-info · 묶음 #669 배포 approval-card). 그래서:
 *   · 숫자(number) 값은 보지 않는다 — 시각 · 횟수 · 크기는 손님 값이 아니다
 *   · ISO 시각 글(2026-12-05T01:02:03.123Z)도 보지 않는다
 *   · 숫자로 시작하거나 끝나는 바늘은 앞뒤가 숫자가 아닐 때만 맞춘다 — (?<!\d)바늘(?!\d)
 *     그래서 글 '1733334111234' 안의 4111 은 걸리지 않고, '4111 1111 1111 1111' 은 걸린다
 *   · 글 바늘(이름 · 표시 글)은 그대로 들어 있는지 본다. 정규식 바늘도 받는다
 * 객체의 키 이름도 함께 본다(값을 키로 숨기는 실수).
 */
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function matcher(needle: string | RegExp): RegExp {
  if (needle instanceof RegExp) return new RegExp(needle.source, needle.flags.replace("g", ""));
  const head = /^\d/.test(needle) ? "(?<!\\d)" : "", tail = /\d$/.test(needle) ? "(?!\\d)" : "";
  return new RegExp(`${head}${escape(needle)}${tail}`);
}

/** value 안 글(키 포함)에서 찾은 바늘 — 없으면 빈 목록 */
export function secretsIn(value: unknown, needles: ReadonlyArray<string | RegExp>): string[] {
  const tests = needles.map((needle) => ({ needle: String(needle), re: matcher(needle) }));
  const found = new Set<string>();
  const seen = new WeakSet<object>();
  const visit = (node: unknown) => {
    if (typeof node === "string") { if (!ISO_TIME.test(node)) for (const t of tests) if (t.re.test(node)) found.add(t.needle); return; }
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) { node.forEach(visit); return; }
    for (const [key, item] of Object.entries(node)) { visit(key); visit(item); }
  };
  visit(value);
  return [...found];
}

/** 바늘이 하나라도 있으면 어느 것인지 말하며 실패 */
export function assertNoSecrets(value: unknown, needles: ReadonlyArray<string | RegExp>, what: string): void {
  const found = secretsIn(value, needles);
  if (found.length) throw new Error(`${what} — 민감한 값이 들어 있어요: ${found.join(", ")}`);
}
