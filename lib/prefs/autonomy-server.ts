import { cookies } from "next/headers";
import { AUTONOMY_COOKIE, autonomyCookieValue, readAutonomyCookie, type AutonomyLevel, type AutonomyStore } from "./autonomy";

/*
 * '어디까지 알아서 할까요' 저장 — 계정에 묶인 쿠키.
 * 계정 설정을 두는 DB 표가 아직 없다(운영 DB 표를 새로 만들지 않았다). 그래서 지금은 이 브라우저에만 남는다 — 다른 기기에서는 기본 단계로 보인다.
 * 쿠키 값에 계정 꼬리표가 들어 있어 같은 기기에서 계정을 바꾸면 앞 계정의 값이 읽히지 않는다. 스크립트는 읽지 못한다(httpOnly).
 * DB 표가 생기면 AutonomyStore 를 그 표로 구현해 autonomyStore() 가 돌려주는 것만 바꾼다(화면 · API · 판정 함수는 그대로).
 */
const YEAR_SECONDS = 365 * 24 * 60 * 60;

export const cookieAutonomyStore: AutonomyStore = {
  async read(owner) { return readAutonomyCookie((await cookies()).get(AUTONOMY_COOKIE)?.value, owner); },
  async write(owner, level: AutonomyLevel) {
    (await cookies()).set(AUTONOMY_COOKIE, autonomyCookieValue(level, owner), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: YEAR_SECONDS });
  },
};

export const autonomyStore = (): AutonomyStore => cookieAutonomyStore;
