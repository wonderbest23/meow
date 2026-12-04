import { cookies } from "next/headers";
import { getServerSupabase } from "../persistence";
import { layeredAutonomyStore } from "./autonomy-db";
import { AUTONOMY_COOKIE, autonomyCookieValue, readAutonomyCookie, readAutonomyCookieChoice, type AutonomyLevel, type AutonomyStore } from "./autonomy";

/*
 * '어디까지 알아서 할까요' 저장 — 운영 표 account_prefs 가 먼저(계정에 묶여 다른 기기에서도 같다, lib/prefs/autonomy-db.ts),
 * DB 가 없거나 표가 없으면 계정에 묶인 쿠키(이 브라우저에만 남는다).
 * 쿠키 값에 계정 꼬리표가 들어 있어 같은 기기에서 계정을 바꾸면 앞 계정의 값이 읽히지 않는다. 스크립트는 읽지 못한다(httpOnly).
 * 화면 · /api/prefs/autonomy · 작업 러너(lib/agent/remote/server.ts readAutonomy)가 모두 autonomyStore() 하나를 쓴다.
 */
const YEAR_SECONDS = 365 * 24 * 60 * 60;

export const cookieAutonomyStore: AutonomyStore = {
  async read(owner) { return readAutonomyCookie((await cookies()).get(AUTONOMY_COOKIE)?.value, owner); },
  async choice(owner) { return readAutonomyCookieChoice((await cookies()).get(AUTONOMY_COOKIE)?.value, owner); },
  async write(owner, level: AutonomyLevel) {
    (await cookies()).set(AUTONOMY_COOKIE, autonomyCookieValue(level, owner), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: YEAR_SECONDS });
  },
};

export const autonomyStore = (): AutonomyStore => layeredAutonomyStore(getServerSupabase(), cookieAutonomyStore);
