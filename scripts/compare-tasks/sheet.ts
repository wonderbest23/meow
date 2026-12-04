import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { CRITERIA, criterionFor } from "./score";
import { CARD_KINDS, FAILURE_TONES, OBSERVATION_KEYS, ORDER_ITEMS, RESULT_KINDS, ROWS, TASKS, type CompareTask } from "./tasks";

/*
 * 참고 앱 쪽 문장 목록 — 실측 에이전트가 가상 폰에 그대로 붙여 넣을 한국어 문장 · 할 일 · 잴 것 · 관찰 JSON 빈칸을 tasks.ts 에서 만든다
 * (같은 표에서 나오므로 우리 실행기와 문장이 한 글자도 다르지 않다).
 *   node --import tsx scripts/compare-tasks/sheet.ts [--out=<저장소 밖 파일>]
 * 저장소에는 결과 파일을 넣지 않는다(참고 앱 이름 · 화면은 저장소 밖에서만).
 */
const blankObservation = (task: CompareTask) => {
  const base: Record<string, unknown> = Object.fromEntries((task.side === "chat" ? OBSERVATION_KEYS : []).map((key) => [key, null]));
  return { ...base, notes: null, extra: Object.fromEntries(task.extra.map((key) => [key, null])) };
};

export function referenceSheet(): string {
  const lines: string[] = [
    "## 쓰는 법",
    "",
    "- 문장은 **그대로** 붙여 넣는다(한국어만 — 클립보드 → `adb shell input keyevent 279`). 일마다 새 대화에서 시작한다.",
    "- '할 일'은 두 서비스에 똑같이 한다. 실제 기관 · 가게에는 보내기 · 예약 · 구매 · 인증 요청을 누르지 않는다. 시험 사이트(httpbin.org · the-internet.herokuapp.com · 데모 페이지)는 승인 · 제출까지 눌러도 된다.",
    "- 다 잰 값은 아래 모양의 JSON 한 파일로: `{ \"service\": \"reference\", \"mode\": \"manual\", \"measuredAt\": \"YYYY-MM-DD\", \"tasks\": { \"C01\": {…}, … } }`. 모르면 null(빈칸은 '못 잼'으로 판정된다).",
    `- 칸 뜻: firstReplyMs 보낸 뒤 첫 글자 또는 상태 줄까지(ms) · doneMs 결과 말이 끝날 때까지 · agentSteps 서버 브라우저 걸음 수(보이면) · humanSteps 손님이 카드 · 화면에서 누르거나 답한 횟수(문장 보내기는 빼고) · statusLines 상태 줄 문구(나온 차례, 같은 것 한 번) · cards 카드 종류 · failureTone 실패 말투 · resultKind 결과 모양 · resultText 결과 한 줄 · order 나온 차례.`,
    `- 카드 종류 낱말: ${CARD_KINDS.join(" · ")}`,
    `- 실패 말투 범주: ${FAILURE_TONES.join(" · ")}`,
    `- 결과 모양: ${RESULT_KINDS.join(" · ")} · 나온 차례 낱말: ${ORDER_ITEMS.join(" · ")}`,
    "",
    "## 같음 판정 기준(점수표 scripts/compare-tasks/score.ts)",
    "",
    ...CRITERIA.map((item) => `- ${item.key}: ${item.label}`),
    "- extra.* 는 일마다 적힌 규칙(equal 같은 값 · presence 있음/없음 · set 모음 · ratio ±30%).",
    "- 일 판정: 판정 항목 중 하나라도 기준을 벗어나면 다름 · 아니고 빈칸이 있으면 못 잼 · 모두 안이면 같음.",
    "",
  ];
  for (const task of TASKS) {
    lines.push(`## ${task.id} ${task.title}${task.gate === "owner" ? " — 사장님 허락 뒤에만" : ""}${task.side === "screen" ? " — 화면 훑기(문장 없음)" : ""}`, "");
    lines.push(`- 덮는 행: ${task.covers.join(", ")}`);
    if (task.site.url) lines.push(`- 사이트: ${task.site.url} (${task.site.kind === "test" ? "시험 사이트" : task.site.kind === "demo" ? "공개 데모" : task.site.kind === "readonly-real" ? "실제 기관 — 읽기 전용" : task.site.kind})`);
    if (task.site.stopAt) lines.push(`- **멈출 자리**: ${task.site.stopAt}`);
    if (task.say.length) { lines.push("- 붙여 넣을 문장(차례대로):"); task.say.forEach((sentence, index) => lines.push(`  ${index + 1}. ${sentence}`)); }
    lines.push("- 할 일:"); task.steps.forEach((step) => lines.push(`  - ${step}`));
    lines.push(`- 잴 것: ${task.expect.join(" · ")}`);
    lines.push(`- 같음 판정: ${task.judge.map((spec) => { const item = criterionFor(spec); return `${item.key}(${item.rule})`; }).join(" · ")}`);
    lines.push("- 관찰 JSON 빈칸:", "", "```json", JSON.stringify({ [task.id]: blankObservation(task) }, null, 2), "```", "");
  }
  lines.push("## 56행 → 일", "", "| 행 | 방법 | 재는 방법 | 일 |", "| --- | --- | --- | --- |");
  const method = { behavior: "행동 비교", proxy: "대리 지표", gated: "허락 뒤", none: "재지 않음" } as const;
  for (const row of ROWS) lines.push(`| ${row.id} | ${method[row.method]} | ${row.method === "none" ? `재지 않음 — ${row.reason}` : row.how} | ${row.tasks.join(", ") || "—"} |`);
  return lines.join("\n");
}

function main() {
  const out = process.argv.find((item) => item.startsWith("--out="))?.slice(6);
  const text = referenceSheet();
  if (out) { writeFileSync(out, `${text}\n`); console.log(`문장 목록: ${out}`); } else console.log(text);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
