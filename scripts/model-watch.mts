/*
 * 새 AI 모델과 요금을 살핀다 — 돈이 들지 않고 열쇠도 쓰지 않는다(공개 요금표만 읽는다).
 *   node --import tsx scripts/model-watch.mts            # 사람이 읽는 줄
 *   node --import tsx scripts/model-watch.mts --json     # 매일 보고가 읽는 값
 *
 * 왜(2026-12-26 사장님): "새로운 api 가 개발이 되면 그걸로도 테스트해서 … 최신 기술과 검증해서 리포트를 1일 단위로 보고해".
 * 하는 일: ① 요금표(lib/llm/cost.ts)에 없는 새 모델 ② 값이 달라진 모델 ③ 일마다(lib/llm/models.ts) 같은 계열의 더 새 모델이 있는지.
 * 하지 않는 일: 모델을 바꾸지 않는다. 바꾸기 전에 같은 시험(scripts/plan-eval)으로 견준다.
 */
import { pathToFileURL } from "node:url";
import { compareModels, PRICE_PAGE, readPrices } from "../lib/llm/model-watch";

async function main() {
  const response = await fetch(PRICE_PAGE, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`요금표 HTTP ${response.status}`);
  const found = compareModels(readPrices(await response.text()));
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(found, null, 1));
    return;
  }
  console.log(found.unknown.length ? `새 모델: ${found.unknown.map(row => `${row.label}(입력 $${row.input}, 출력 $${row.output})`).join(", ")}` : "새 모델 없음");
  for (const row of found.changed) console.log(`값이 달라짐: ${row.model} — ${row.was} → ${row.now}`);
  for (const row of found.upgrades) console.log(`더 새 모델 있음: ${row.work} — ${row.model} → ${row.newest} (${row.price})`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
