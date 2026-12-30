/*
 * 새 배포에 지난 배포들의 화면 파일(/_next/static — 이름에 내용 지문이 든 CSS · 스크립트 · 글꼴)을 함께 싣는다.
 *
 * 왜: 클라우드플레어는 배포마다 그 배포에 든 파일만 답한다. 배포 전에 연 화면(열어 둔 탭 · 뒤에 둔 앱 · 배포가 퍼지는 동안 옛 판이 답한 HTML)이
 * 그 뒤에 옛 파일을 찾으면 404 라 화면이 깨지거나 로딩에서 멈춘다(2026-12-30). 클라우드플레어 문서가 권하는 방법이다:
 * https://developers.cloudflare.com/workers/versions-and-deployments/version-skew/
 *
 * 하는 일(npm run deploy · upload 가 묶은 뒤 올리기 전에 부른다):
 *   지금 빌드의 파일을 .open-next-kept 에 모으고, 거기 있던 지난 파일 중 지금 빌드에 없는 것을 .open-next/assets 에 더한다(있는 파일은 덮지 않는다).
 *   마지막으로 쓰인 지 KEEP_DAYS 가 지났거나 MAX_FILES 를 넘는 오래된 것은 뺀다. 이미 올라가 있는 파일은 다시 올라가지 않는다.
 * 모아 둔 폴더는 배포 작업의 저장소(.github/workflows/deploy.yml 의 actions/cache)가 다음 배포로 넘긴다. 저장소가 비면 예전처럼 새 파일만 올라간다.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

export const KEEP_DAYS = 14;
/** 클라우드플레어 한도는 배포 하나에 2만 개(무료) — 다른 파일 천여 개를 더해도 넉넉히 아래 */
export const MAX_FILES = 8000;
const STATIC = "_next/static";

const list = (dir) => existsSync(dir) ? readdirSync(dir, { recursive: true, withFileTypes: true }).filter((item) => item.isFile()).map((item) => relative(dir, join(item.parentPath, item.name)).split(sep).join("/")) : [];
const copy = (from, to) => { mkdirSync(dirname(to), { recursive: true }); copyFileSync(from, to); };

export function keepPageFiles({ assets, kept, now = Date.now(), maxFiles = MAX_FILES }) {
  const live = join(assets, STATIC), store = join(kept, "files"), note = join(kept, "seen.json");
  const current = list(live);
  if (!current.length) throw new Error(`${live} 에 화면 파일이 없다 — 빌드가 달라졌으면 이 스크립트도 고친다(${STATIC})`);

  let seen = {};
  try { seen = { ...JSON.parse(readFileSync(note, "utf8")) }; } catch { /* 처음이거나 상했다 — 지금 빌드부터 다시 모은다 */ }
  for (const path of current) { copy(join(live, path), join(store, path)); seen[path] = now; }

  // 최근에 쓰인 것부터 — 지금 빌드의 파일은 언제나 앞이다
  const stored = list(store).sort((a, b) => (seen[b] ?? 0) - (seen[a] ?? 0)), next = {}, isCurrent = new Set(current);
  let added = 0, dropped = 0;
  stored.forEach((path, at) => {
    if (!isCurrent.has(path) && (at >= maxFiles || now - (seen[path] ?? 0) > KEEP_DAYS * 86_400_000)) { rmSync(join(store, path)); dropped++; return; }
    next[path] = seen[path];
    if (!isCurrent.has(path)) { copy(join(store, path), join(live, path)); added++; }
  });
  writeFileSync(note, JSON.stringify(next));
  return { current: current.length, added, dropped };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { current, added, dropped } = keepPageFiles({ assets: ".open-next/assets", kept: ".open-next-kept" });
  console.log(`· 화면 파일 — 이번 ${current}개, 지난 배포에서 함께 싣는 것 ${added}개, 오래돼 뺀 것 ${dropped}개`);
}
