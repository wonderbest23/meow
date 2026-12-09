import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/*
 * 규칙: 화면 글 함수(useT)는 언어가 같으면 같은 함수다.
 *   그리기마다 새 함수를 돌려주면, 그 함수를 useCallback · useEffect · useMemo 의존에 넣은 부품이 그릴 때마다 다시 돈다 —
 *   2026-12-09 관리자 신청 목록(app/admin/apply)이 불러오기를 끝없이 되풀이했다(1초에 수백 번).
 *   ① useT 는 useMemo 로 언어에 묶는다(lib/i18n/client.tsx 한 곳)
 *   ② 화면 파일이 translator(...) 를 그리기 안에서 직접 만들어 훅 의존에 넣지 않는다(useT 를 쓴다)
 */
const root = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(root, path), "utf8");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir))) {
    const path = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) continue;
    if (statSync(join(root, path)).isDirectory()) walk(path, out);
    else if (/\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

function main() {
  const client = read("lib/i18n/client.tsx");
  assert.match(client, /export function useT\(\) \{\s*const locale = useLocale\(\);\s*return useMemo\(\(\) => translator\(locale\), \[locale\]\);\s*\}/, "① useT 는 언어에 묶은 같은 함수");

  const bad: string[] = [];
  for (const file of [...walk("app"), ...walk("components")]) {
    const text = read(file);
    // 그리기 안에서 만든 translator 를 이름에 담고(const x = translator(...)), 그 이름을 훅 의존 배열에 넣는 꼴
    for (const match of text.matchAll(/const (\w+) = translator\(/g)) {
      const name = match[1]!;
      if (new RegExp(`\\}, \\[[^\\]]*\\b${name}\\b[^\\]]*\\]\\)`).test(text)) bad.push(`${file}: ${name}`);
    }
  }
  assert.deepEqual(bad, [], "② 그리기마다 새로 만든 translator 를 훅 의존에 넣지 않는다 — useT 를 쓴다");
  console.log("rule-stable-translator: 화면 글 함수는 언어가 같으면 같은 함수 · 훅 의존에 새 함수 없음");
}

main();
