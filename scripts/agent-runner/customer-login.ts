import type { ScreenElement } from "../../lib/agent/run/types";

/*
 * 시험 속 '가짜 손님'의 로그인 넘겨받기 — 진짜 손님과 같은 길(넘겨받기 통로 POST /runs/:id/input)로만 입력한다. 실제 AI · 유료 서비스 0원.
 * 두뇌가 고른 화면에 따라 두 길:
 *   비밀번호 칸이 있다 → 아이디 · 비밀번호(가짜 사이트는 아무 값이나 통과) → [로그인]
 *   비밀번호 칸이 없다 → 간편인증 창(scripts/agent-runner/fake-site.ts 의 /simple): 인증 회사 KAKAO → 이름 · 생년월일 8자리 · 휴대폰 뒤 8자리 → 전체동의 → [인증 요청] → [인증 완료]
 * 넣는 값은 누가 봐도 가짜다(진짜 계정 · 사람 아님). 2026-12-06 두뇌가 간편인증 창을 고르면 비밀번호 칸을 못 찾아 죽던 것을 고침(reading 'x').
 * 대본 두뇌 확인: node --import tsx scripts/agent-runner/e2e.ts --simple-login (크롬 필요 · AI 0원)
 */
export const FAKE_CUSTOMER = Object.freeze({ userId: "e2e-sonnim", password: "e2e-비밀번호-Zx81!", name: "가짜손님", birth: "19000101", phoneTail: "00000000" });

export type CustomerIo = {
  /** 지금 화면의 요소(드라이버가 읽은 그대로) */
  read(): Promise<{ elements: ScreenElement[] }>;
  /** 화면 크기(픽셀) — 누르는 자리를 0~1 비율로 바꿀 때 */
  size: { width: number; height: number };
  /** 넘겨받기 통로로 보낸다(비율 좌표 누르기 · 글자 넣기 · 내리기) */
  input(event: { type: "tap"; x: number; y: number } | { type: "text"; text: string } | { type: "scroll"; dy: number }): Promise<unknown>;
  sleep(ms: number): Promise<unknown>;
};

const tapOf = (io: CustomerIo, el: ScreenElement) => io.input({ type: "tap", x: (el.rect.x + el.rect.w / 2) / io.size.width, y: Math.min(el.rect.y + el.rect.h / 2, io.size.height - 2) / io.size.height });
const textField = (el: ScreenElement) => (el.kind === "input" && !["checkbox", "radio", "hidden", "file", "range", "color"].includes(el.inputType ?? "")) || el.kind === "textarea";

/** 찾을 때까지 조금씩 내려 본다 — 못 찾으면 무엇을 못 찾았는지 말하고 멈춘다(undefined 를 누르다 죽지 않게) */
async function find(io: CustomerIo, what: string, match: (el: ScreenElement) => boolean): Promise<ScreenElement> {
  for (let i = 0; i < 10; i++) {
    const { elements } = await io.read();
    const found = elements.find(match);
    if (found) return found;
    await io.input({ type: "scroll", dy: 300 }); await io.sleep(250);
  }
  throw new Error(`손님 화면에서 '${what}'을(를) 찾지 못했어요`);
}

/** 화면에 맞는 길로 로그인한다 — 고른 길을 돌려준다 */
export async function customerSignIn(io: CustomerIo): Promise<"password" | "simple"> {
  const { elements } = await io.read();
  const secret = elements.find((el) => el.kind === "input" && el.inputType === "password");
  if (secret) {
    const user = elements.find((el) => textField(el) && el.inputType !== "password");
    if (!user) throw new Error("손님 화면에서 아이디 칸을 찾지 못했어요");
    await tapOf(io, user); await io.input({ type: "text", text: FAKE_CUSTOMER.userId });
    await tapOf(io, secret); await io.input({ type: "text", text: FAKE_CUSTOMER.password });
    await tapOf(io, await find(io, "로그인 버튼", (el) => el.kind === "button" && /^로그인$/.test(el.label.trim())));
    await io.sleep(600);
    return "password";
  }
  // 간편인증 창 — 인증 회사를 고르면 화면이 다시 그려지므로 고른 뒤 다시 읽는다
  const kakao = await find(io, "KAKAO 인증 회사", (el) => (el.kind === "link" || el.kind === "button" || el.kind === "other") && /KAKAO|카카오|선택됨/.test(el.label));
  if (!/선택됨/.test(kakao.label)) { await tapOf(io, kakao); await io.sleep(600); }
  const fill = async (what: string, match: (el: ScreenElement) => boolean, text: string) => { await tapOf(io, await find(io, what, (el) => textField(el) && match(el))); await io.input({ type: "text", text }); };
  await fill("이름 칸", (el) => /^이름/.test(el.label.trim()), FAKE_CUSTOMER.name);
  await fill("생년월일 칸", (el) => /생년월일/.test(el.label), FAKE_CUSTOMER.birth);
  await fill("휴대폰 번호 칸", (el) => /휴대폰\s*번호/.test(el.label) && !/앞자리/.test(el.label), FAKE_CUSTOMER.phoneTail);
  const agree = await find(io, "전체동의 체크", (el) => el.kind === "input" && el.inputType === "checkbox" && /전체\s*동의/.test(el.label));
  if (!agree.checked) await tapOf(io, agree);
  await tapOf(io, await find(io, "인증 요청 버튼", (el) => el.kind === "button" && /^인증\s*요청$/.test(el.label.trim())));
  await io.sleep(800);
  await tapOf(io, await find(io, "인증 완료 버튼", (el) => el.kind === "button" && /^인증\s*완료$/.test(el.label.trim())));
  await io.sleep(600);
  return "simple";
}
