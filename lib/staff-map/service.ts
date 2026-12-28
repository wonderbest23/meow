import type { KeyRing } from "../agent/vault-sealed/crypto";
import type { AgentIdentity } from "../agent/remote/service";
import type { Fetch } from "../connect/oauth";
import type { StaffMapAi } from "./classify";
import { staffGoogleCallback, staffGoogleClient, staffMapOn, STAFF_MAP_LIMITS, WORK_MAP_HREF, type StaffMapLimits } from "./config";
import { fixtureSource, PREVIEW_FIXTURES, type FixtureName } from "./fixtures";
import { finishGoogleGrant, openGrant, revokeGoogle, startGoogleGrant } from "./google-grant";
import { googleSource, GoogleReadError } from "./google-read";
import { scanWorkMap, WorkMapLeakError } from "./scan";
import type { WorkMap, WorkSource } from "./types";

/*
 * 일 지도 길(/api/people/work-map/*) — 판단만 여기(서버 연결은 server.ts). 시험: scripts/staff-map.test.ts
 * 문: 꺼져 있으면(STAFF_MAP_ENABLED · 미리보기 쿠키 둘 다 없음) 404 → 로그인 없으면 401 → 운영자가 아니면 404. 손님에게 대화를 열어도 손님에게는 없다
 *   scan     훑기 — 합성 미리보기에서만 시험 자료(office · alerts), 그 밖에는 구글 '훑기 표'(봉인 쿠키)가 있어야. 하루 scansPerDay 번.
 *            끝나면(성공 · 실패 모두) 구글 열쇠를 돌려주고 표 쿠키를 지운다. 지도는 응답으로만 — 서버에 저장하지 않는다(화면이 이 기기에 둔다)
 *   google   구글 허락 화면으로(클라이언트 · 연결 열쇠가 없으면 '준비 중')
 *   callback 돌아온 길 — 코드 교환 · 권한 범위 확인 → 훑기 표 쿠키 → 일 지도 화면(?granted=1). 오류는 ?error=코드
 */
export type StaffMapDeps = {
  env?: Record<string, string | undefined>;
  isOperator(email: string | null): boolean;
  /** 합성 미리보기인가(lib/synthetic-preview.ts) — 시험 자료는 여기서만 */
  synthetic(): boolean;
  /** 합성 미리보기의 시험 쿠키 syn_staffmap=1(운영에서는 늘 false) */
  previewCookie(): Promise<boolean>;
  keyRing(): Promise<KeyRing | null>;
  fetch: Fetch;
  /** 이 계정의 AI 부르기 — 열쇠가 없으면 null(코드로만 묶는다) */
  ai(ownerHash: string): StaffMapAi | null;
  /** 하루 훑기 횟수 — 넘으면 false */
  admitScan(ownerHash: string, limit: number): Promise<boolean>;
  now?: () => Date;
  limits?: StaffMapLimits;
};
type Fail = { status: number; body: { error: { code: string; message: string } } };
const fail = (status: number, code: string, message: string): Fail => ({ status, body: { error: { code, message } } });
export const STAFF_NOT_FOUND = () => fail(404, "NOT_FOUND", "찾는 화면이 없어요.");
const nowOf = (deps: StaffMapDeps) => (deps.now ?? (() => new Date()))();

export async function staffMapGate(identity: AgentIdentity | null, deps: StaffMapDeps): Promise<{ identity: AgentIdentity } | Fail> {
  const previewCookie = deps.synthetic() ? await deps.previewCookie().catch(() => false) : false;
  if (!staffMapOn({ operator: true, env: deps.env, previewCookie })) return STAFF_NOT_FOUND();
  if (!identity) return fail(401, "UNAUTHORIZED", "로그인해 주세요.");
  if (!staffMapOn({ operator: deps.isOperator(identity.email), env: deps.env, previewCookie })) return STAFF_NOT_FOUND();
  return { identity };
}
const isFail = (value: unknown): value is Fail => Boolean(value) && typeof value === "object" && "status" in (value as object);

export type ScanOutcome = { status: number; body: { map: WorkMap } | Fail["body"]; clearGrant: boolean };

export async function scanHandler(identity: AgentIdentity | null, body: unknown, grantCookie: string | null | undefined, deps: StaffMapDeps): Promise<ScanOutcome> {
  const gate = await staffMapGate(identity, deps);
  if (isFail(gate)) return { ...gate, clearGrant: false };
  const owner = gate.identity.ownerHash, now = nowOf(deps), limits = deps.limits ?? STAFF_MAP_LIMITS;
  const fixture = body && typeof body === "object" && typeof (body as { fixture?: unknown }).fixture === "string" ? (body as { fixture: string }).fixture : null;
  let source: WorkSource;
  let release: (() => Promise<unknown>) | null = null;
  if (fixture !== null) {
    // 시험 자료는 합성 미리보기에서만 — 운영에서 보내면 없는 길
    if (!deps.synthetic() || !(PREVIEW_FIXTURES as readonly string[]).includes(fixture)) return { ...STAFF_NOT_FOUND(), clearGrant: false };
    source = fixtureSource(fixture as FixtureName, now);
  } else {
    const ring = await deps.keyRing().catch(() => null), client = staffGoogleClient(deps.env);
    const grant = ring && client ? await openGrant(ring, owner, grantCookie, now) : null;
    if (!grant || !client) return { ...fail(409, "STAFF_NO_GRANT", "구글을 먼저 연결해 주세요."), clearGrant: Boolean(grantCookie) };
    source = googleSource(deps.fetch, grant.accessToken, grant.scopes, limits);
    release = () => revokeGoogle(deps.fetch, client, grant.accessToken);
  }
  try {
    // 하루 상한은 진짜 구글 훑기(진짜 AI 비용)에만 — 합성 미리보기의 시험 자료는 가짜 AI 라 세지 않는다(화면 규칙을 같은 서버에서 다시 돌려도 막히지 않게)
    if (release && !(await deps.admitScan(owner, limits.scansPerDay))) return { ...fail(429, "STAFF_DAILY_LIMIT", "오늘은 더 훑을 수 없어요. 내일 다시 해 주세요."), clearGrant: Boolean(release) };
    const { map } = await scanWorkMap({ source, ai: deps.ai(owner), now, limits });
    return { status: 200, body: { map }, clearGrant: Boolean(release) };
  } catch (error) {
    if (error instanceof WorkMapLeakError) return { ...fail(500, "STAFF_LEAK", "업무 지도를 만들지 못했어요."), clearGrant: Boolean(release) };
    if (error instanceof GoogleReadError && error.code === "STAFF_GOOGLE_AUTH") return { ...fail(409, "STAFF_NO_GRANT", "구글을 다시 연결해 주세요."), clearGrant: true };
    return { ...fail(502, "STAFF_SCAN_FAILED", "훑지 못했어요. 잠시 뒤 다시 해 주세요."), clearGrant: Boolean(release) };
  } finally {
    // 한 번 훑으면 열쇠를 돌려준다 — 성공 · 실패 모두
    if (release) await release().catch(() => undefined);
  }
}

/** 구글 허락 화면으로 — { redirect, cookie } 또는 실패 */
export async function googleStartHandler(identity: AgentIdentity | null, deps: StaffMapDeps): Promise<{ status: number; redirect: string | null; cookie: string | null; body?: Fail["body"] }> {
  const gate = await staffMapGate(identity, deps);
  if (isFail(gate)) return { status: gate.status, redirect: null, cookie: null, body: gate.body };
  const client = staffGoogleClient(deps.env), ring = await deps.keyRing().catch(() => null);
  if (!client || !ring) return { status: 303, redirect: `${WORK_MAP_HREF}?error=STAFF_GOOGLE_NOT_READY`, cookie: null };
  const started = await startGoogleGrant({ ring, ownerHash: gate.identity.ownerHash, client, callback: staffGoogleCallback(deps.env), now: nowOf(deps) });
  return { status: 303, redirect: started.url, cookie: started.cookie };
}

/** 돌아온 길 — 일 지도 화면 주소(+ 훑기 표 쿠키) */
export async function googleCallbackHandler(identity: AgentIdentity | null, query: { code?: string | null; state?: string | null; error?: string | null }, pendingCookie: string | null | undefined, deps: StaffMapDeps): Promise<{ status: number; redirect: string | null; grantCookie: string | null; body?: Fail["body"] }> {
  const gate = await staffMapGate(identity, deps);
  if (isFail(gate)) return { status: gate.status, redirect: null, grantCookie: null, body: gate.body };
  const client = staffGoogleClient(deps.env), ring = await deps.keyRing().catch(() => null);
  if (!client || !ring) return { status: 303, redirect: `${WORK_MAP_HREF}?error=STAFF_GOOGLE_NOT_READY`, grantCookie: null };
  const result = await finishGoogleGrant({ ring, ownerHash: gate.identity.ownerHash, client, callback: staffGoogleCallback(deps.env), fetch: deps.fetch, now: nowOf(deps), query, cookie: pendingCookie });
  if (!result.ok) return { status: 303, redirect: `${WORK_MAP_HREF}?error=${encodeURIComponent(result.code)}`, grantCookie: null };
  return { status: 303, redirect: `${WORK_MAP_HREF}?granted=1`, grantCookie: result.cookie };
}
