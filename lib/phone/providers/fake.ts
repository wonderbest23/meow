import type { PhoneScript } from "../script";
import type { PhoneTranscriptPiece } from "../transcript";
import type { PhoneVendor, PhoneVendorStatus } from "../types";

/*
 * 가짜 전화 업체 — 시험과 합성 미리보기용. 아무 데도 걸지 않는다(실제 번호 · 사람 · 가게 0). 열쇠가 필요 없다.
 * 상태는 '건 때 · 끊기 누른 때 · 지금'만으로 정해진다(저장하는 것이 없다) — 서버가 여러 개여도 같은 답.
 *   answered  6초 울림 → 받음 → 우리 첫마디(안내) → 상대 인사 → 질문마다 묻고 답 → 인사 → 끝. 줄마다 1.5초는 진행 줄, 그 뒤 확정
 *   no_answer · declined · busy · failed  받지 않고 끝(결과만)
 * 끊기를 누르면 받기 전이면 canceled, 받은 뒤면 그때까지의 받아쓰기로 끝. 상대 말에는 '(가짜 통화)' 표시가 붙는다.
 */
export type FakePhoneScenario = "answered" | "no_answer" | "declined" | "busy" | "failed";
const RING_MS = 6_000, LINE_MS = 3_500, SETTLE_MS = 1_500;
const FAKE_MARK = " (가짜 통화)";
/** 질문마다 상대가 하는 가짜 답 — 요약 근거 시험에 숫자가 든 답 */
const FAKE_ANSWERS = ["네, 그건 2만 원이에요", "이틀 뒤에 받으실 수 있어요", "평일 오전 10시부터 열어요", "메일로 보내 주시면 돼요", "네, 가능해요"];

function plan(script: PhoneScript): Array<{ speaker: "me" | "them"; text: string }> {
  const lines: Array<{ speaker: "me" | "them"; text: string }> = [{ speaker: "me", text: script.firstMessage }, { speaker: "them", text: `네, ${script.counterpart}입니다.${FAKE_MARK}` }];
  script.questions.forEach((question, index) => { lines.push({ speaker: "me", text: `${question}, 여쭤봐도 될까요?` }); lines.push({ speaker: "them", text: `${FAKE_ANSWERS[index % FAKE_ANSWERS.length]}.${FAKE_MARK}` }); });
  lines.push({ speaker: "me", text: "감사합니다. 사장님께 그대로 전해 드릴게요." });
  return lines;
}

export function createFakePhone(options: { scenario?: FakePhoneScenario } = {}) {
  const scenario = options.scenario ?? "answered";
  const placed: Array<{ callId: string; to: string; script: PhoneScript }> = [], hangups: string[] = [];
  const state = { leakRecording: false };
  const vendor: PhoneVendor = {
    info: { id: "fake", label: "가짜 전화", keys: [], wired: true, docs: "", cost: "0원" },
    async place(input) { placed.push(input); return { vendorCallId: `fake-${input.callId}` }; },
    async hangup(input) { hangups.push(input.vendorCallId); },
    async status({ script, startedAt, hangupAt, now }): Promise<PhoneVendorStatus> {
      const leak = state.leakRecording ? { recordingUrl: "https://example.invalid/call.wav", audio: "UklGRg==" } : {};
      if (scenario !== "answered") {
        const endsAt = startedAt + (scenario === "no_answer" ? 20_000 : 5_000);
        if (hangupAt && hangupAt < endsAt) return now >= hangupAt ? { phase: "ended", endedAt: hangupAt, outcome: "canceled", transcript: [] } : { phase: "dialing", transcript: [] };
        return now >= endsAt ? { phase: "ended", endedAt: endsAt, outcome: scenario, transcript: [] } : { phase: "dialing", transcript: [] };
      }
      const answeredAt = startedAt + RING_MS;
      if (hangupAt && hangupAt < answeredAt) return now >= hangupAt ? { phase: "ended", endedAt: hangupAt, outcome: "canceled", transcript: [] } : { phase: "dialing", transcript: [] };
      if (now < answeredAt) return { phase: "dialing", transcript: [] };
      const lines = plan(script), naturalEnd = answeredAt + lines.length * LINE_MS + SETTLE_MS;
      const capEnd = startedAt + script.maxSeconds * 1000;
      const endsAt = Math.min(naturalEnd, capEnd, hangupAt ? hangupAt + 1_000 : Infinity);
      const at = Math.min(now, endsAt);
      const transcript: PhoneTranscriptPiece[] = [];
      lines.forEach((line, index) => {
        const begins = answeredAt + index * LINE_MS;
        if (at < begins) return;
        const settled = at >= begins + SETTLE_MS || now >= endsAt;
        transcript.push({ seq: index + 1, speaker: line.speaker, text: settled ? line.text : line.text.slice(0, Math.max(1, Math.ceil(line.text.length / 2))), final: settled });
      });
      const ended = now >= endsAt;
      const theirs = lines.filter((line) => line.speaker === "them").slice(1);
      const analysis = ended ? {
        found: script.questions.slice(0, theirs.length).map((question, index) => ({ text: `${question}: ${theirs[index].text.replace(FAKE_MARK, "").replace(/\.$/, "")}`, quote: theirs[index].text.replace(FAKE_MARK, "").replace(/\.$/, "") })).filter((item) => transcript.some((piece) => piece.final && piece.text.includes(item.quote))),
        promised: [], todo: [],
      } : undefined;
      return { phase: ended ? "ended" : "live", answeredAt, ...(ended ? { endedAt: endsAt, outcome: "answered", analysis } : {}), transcript, ...leak } as PhoneVendorStatus;
    },
  };
  return { vendor, placed, hangups, get leakRecording() { return state.leakRecording; }, set leakRecording(value: boolean) { state.leakRecording = value; } };
}
