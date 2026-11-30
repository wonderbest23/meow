import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 대화 기록에는 손님 말과 AI 답만 — 화면 상태가 바뀐 것('일반 모드로 바꿨어요…')을 말풍선으로 쌓지 않는다(2026-11-30 사장님: "버그 같다, 다시는 안 생기게").
 * 그런 말이 쌓이면 말풍선 하나마다 위아래 여백과 시각·복사 줄이 붙어 대화 사이가 크게 벌어졌다.
 */
const service = readFileSync(new URL("../lib/plan-builder/intake-service.ts", import.meta.url), "utf8");
// 1) 대화 방식 바꾸기(depth)는 메시지를 쌓지 않는다
const depthBlock = service.slice(service.indexOf('command.action === "depth"'), service.indexOf('command.action === "name"'));
assert.ok(depthBlock.length > 0, "depth 처리 블록을 찾지 못했다");
assert.ok(!/coach\.messages\.push/.test(depthBlock), "대화 방식 바꾸기가 대화에 말을 쌓는다");
assert.ok(!/"[^"\n]*모드로 바꿨어요/.test(service), "'…모드로 바꿨어요' 말이 서버에 남아 있다");
// 2) 예전에 저장된 방식 바꿈 말은 화면에서 숨긴다
const panels = readFileSync(new URL("../app/plan/chat/intake-ui/IntakePanels.tsx", import.meta.url), "utf8");
assert.ok(/message\.id\.endsWith\(":depth"\)\) return null/.test(panels), "예전 ':depth' 말을 숨기지 않는다");
// 3) 앞 AI 답의 시각 · 복사 줄은 자리째 뺀다(투명하게만 숨기면 답 사이가 크게 벌어진다)
const css = readFileSync(new URL("../app/plan/chat/intake.module.css", import.meta.url), "utf8");
assert.ok(/\.chatHistory > \.chatTurn:not\(:last-child\) > \.messageMeta \{ display: none; \}/.test(css), "앞 답의 시각 줄을 자리째 빼지 않는다");
assert.ok(!/\.messageMeta \{ opacity: 0;/.test(css), "시각 줄을 투명하게만 숨겨 자리가 남는다");
console.log("chat-state-notices: 6 checks passed");
