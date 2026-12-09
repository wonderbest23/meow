import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkMessage } from "../lib/talk/protocol";

/*
 * 규칙: 까닭이 정해진 거절(하루 한도 · 막힘 · 너무 긺 …)로 못 보낸 말은 탭을 옮기거나 · 화면을 다시 열거나 · 새로 고쳐도 그 까닭을 지킨다.
 *   '연결이 끊겨 보내지 못했어요'로 바뀌지 않고, 연결되면 다시 보내는 줄(재전송)에도 들어가지 않는다 — 다시 보내는 것은 연결 때문에 못 보낸 말뿐.
 * 2026-12-10 손님 대화 점검 7차 6: 하루 한도로 거절된 말이 '전송 안 됨' + 한도 띠였는데, 내 설정에 갔다가 대화로 돌아오니 띠가 '연결이 끊겨 …'로 바뀌었다.
 *   까닭: 말에 남는 것은 까닭 글(sendError)뿐이라, 다시 열 때 '맨 끝의 못 보낸 말 = 끊긴 말'로 보고 모두 재전송 줄에 넣고 연결 띠를 띄웠다.
 * 구조: 못 보낸 말에 실패 종류(sendFail — 실패 표 lib/talk/fail-table.ts 의 kind)를 함께 남기고(기기 저장본도 지킨다),
 *   재전송 여부 · 다시 열 때의 띠는 그 종류의 다음 행동(next === "auto")으로만 정한다(lib/talk/send-fail.ts).
 * 칸(실제 AI 0):
 *   1) 실패 표의 모든 종류 — 표시(sendMark) → 기기 저장본 왕복 → 재전송은 auto 종류만 · 다시 열면 거절 종류는 그 까닭 띠, auto 종류는 띠 없이 재전송
 *   2) 하루 한도의 서버 문장('오늘 오전 4시에 …')이 다시 열어도 글자 그대로
 *   3) 예전 저장본(종류 없이 까닭 글만) — 연결 띠 글이면 재전송, 다른 글이면 거절로 본다
 *   4) 화면(app/plan/talk/Talk.tsx)이 이 함수들을 거친다 — 끊김 · 거절 표시, 재전송 줄, 다시 열기
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  const { TALK_FAIL_TABLE, TALK_FAIL_KINDS, talkFailure } = await import("../lib/talk/fail-table");
  const { TALK_MESSAGES } = await import("../lib/talk/protocol");
  const { cleanTalkMessages } = await import("../lib/talk/storage");
  const mod = await import("../lib/talk/send-fail").catch(() => null) as Record<string, unknown> | null;
  const need = <T>(name: string) => { const value = mod?.[name]; if (typeof value !== "function") throw new Error(`lib/talk/send-fail.ts ${name} 가 없다`); return value as T; };
  const roundTrip = (messages: TalkMessage[]) => cleanTalkMessages(JSON.parse(JSON.stringify(messages)));
  const said = (id: string, extra: Partial<TalkMessage>): TalkMessage => ({ id, role: "user", text: "직접 구운 쿠키를 온라인으로 팔고 싶어요", at: 1_000, ...extra });
  const answered: TalkMessage[] = [{ id: "u0", role: "user", text: "유튜브 편집 일을 하는데 사업자를 내야 할지 모르겠어요", at: 500 }, { id: "u0-a", role: "assistant", text: "보통 사업자등록을 하고 일해요.", at: 600 }];

  await rule("1) 실패 표의 모든 종류 — 저장본 왕복 뒤에도 재전송은 auto 만 · 거절은 그 까닭 띠", () => {
    const sendMark = need<(line: string, kind: string) => Partial<TalkMessage>>("sendMark");
    const resendable = need<(message: TalkMessage) => boolean>("resendable");
    const reopenSend = need<(messages: TalkMessage[]) => { resend: string[]; band: string }>("reopenSend");
    for (const kind of TALK_FAIL_KINDS) {
      const row = TALK_FAIL_TABLE[kind];
      const [kept] = roundTrip([said(`m-${kind}`, sendMark(row.line, kind))]).slice(-1);
      assert.ok(kept?.sendError, `${kind}: 저장본에 까닭 글이 남는다`);
      assert.equal(resendable(kept!), row.next === "auto", `${kind}: 재전송 ${row.next === "auto" ? "해야" : "하면 안"} 한다`);
      const back = reopenSend(roundTrip([...answered, said(`m-${kind}`, sendMark(row.line, kind))]));
      if (row.next === "auto") { assert.deepEqual(back.resend, [`m-${kind}`], kind); assert.equal(back.band, "", `${kind}: 연결 띠는 화면의 cut 이 띄운다`); }
      else { assert.deepEqual(back.resend, [], `${kind}: 다시 열어도 재전송하지 않는다`); assert.equal(back.band, row.line, `${kind}: 다시 열어도 그 까닭 띠`); assert.notEqual(back.band, TALK_MESSAGES.unsent); }
    }
  });

  await rule("2) 하루 한도의 서버 문장은 다시 열어도 글자 그대로", () => {
    const sendMark = need<(line: string, kind: string) => Partial<TalkMessage>>("sendMark");
    const reopenSend = need<(messages: TalkMessage[]) => { resend: string[]; band: string }>("reopenSend");
    const line = "오늘 쓸 수 있는 대화를 다 써서 보내지 못했어요. 오늘 오전 4시에 다시 채워지니 그때 보내 주세요.";
    const failure = talkFailure({ status: 429, code: "TALK_DAILY_LIMIT", message: line });
    assert.equal(failure.line, line);
    const back = reopenSend(roundTrip([...answered, said("cap", sendMark(failure.line, failure.kind))]));
    assert.deepEqual(back, { resend: [], band: line });
  });

  await rule("3) 예전 저장본(종류 없이 까닭 글만)", () => {
    const resendable = need<(message: TalkMessage) => boolean>("resendable");
    const reopenSend = need<(messages: TalkMessage[]) => { resend: string[]; band: string }>("reopenSend");
    assert.equal(resendable(said("old-net", { sendError: TALK_MESSAGES.unsent })), true, "연결 띠 글이면 재전송");
    assert.equal(resendable(said("old-cap", { sendError: TALK_MESSAGES.dailyLimit })), false, "다른 글이면 거절");
    assert.deepEqual(reopenSend([...answered, said("old-cap", { sendError: TALK_MESSAGES.dailyLimit })]), { resend: [], band: TALK_MESSAGES.dailyLimit });
    assert.deepEqual(reopenSend([...answered, { ...answered[0]!, id: "x", sendError: TALK_MESSAGES.dailyLimit }, { id: "x-a", role: "assistant", text: "답", at: 2_000 }]), { resend: [], band: "" }, "답이 온 뒤의 옛 거절은 띠를 다시 띄우지 않는다");
  });

  await rule("4) 화면이 이 함수들을 거친다", () => {
    const talk = read("app/plan/talk/Talk.tsx");
    assert.match(talk, /from "\.\.\/\.\.\/\.\.\/lib\/talk\/send-fail"/, "Talk.tsx 가 lib/talk/send-fail 을 쓴다");
    assert.match(talk, /const offline = \([^)]*\) => \{[\s\S]*?sendMark\(TALK_MESSAGES\.unsent, kind\)/, "끊김 표시에 종류");
    assert.match(talk, /const refused = \([^)]*\) => \{[\s\S]*?sendMark\(why, kind\)/, "거절 표시에 종류");
    assert.match(talk, /const backlog = useCallback\(\(\) => all\.current\.filter\(\(message\) => resendable\(message\)/, "재전송 줄은 resendable 만");
    assert.match(talk, /reopenSend\(all\.current\)/, "다시 열 때 reopenSend");
    assert.doesNotMatch(talk, /forEach\(\(message, index\) => \{ if \(message\.sendError && index > lastSpoken\) pending\.current\.add/, "까닭을 보지 않고 못 보낸 말을 모두 재전송 줄에 넣지 않는다");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-refused-keeps-reason: all rules passed");
}
void main();
