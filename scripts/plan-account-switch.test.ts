import assert from "node:assert/strict";
import { createRequire } from "node:module";
import type { PlanState } from "../lib/plan-builder/plan-store";
import { TALK_DRAFT_KEEP } from "../lib/talk/draft-keep";

/*
 * 계정 연결 기능(ownerKey)이 꺼진 운영 그대로 — 로그아웃 없이 다른 계정으로 로그인해도
 * 이전 계정의 기기 저장본이 새 계정 화면에 보이거나 새 계정 서버에 올라가면 안 된다.
 * 비회원 → 첫 로그인은 지금처럼 이어 준다.
 * 되살아난 화면 규칙: 뒤로 가기로 브라우저가 되살린 화면(pageshow 의 persisted 가 참)은, 그 화면이 마지막으로 확인한 계정과 지금 기기의 계정 표식이 다르면 스스로 새로 고친다.
 *   (보관돼 있던 화면은 다른 탭의 계정 바뀜을 알리는 storage 이벤트를 받지 못한다. 같은 계정이면 아무 일도 하지 않는다 — 새로 고침을 되풀이하지 않는다)
 */
const KEY = "oneul-plan-demo-v1";
const ACCOUNT = "oneul-plan-cache-account";

function storage() {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    key: (index: number) => [...values.keys()][index] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

function state(...ids: string[]): PlanState {
  return {
    business: { name: ids[0] ?? "", description: "", role: "", industry: "", region: "", stage: "" },
    plans: ids.map(id => ({ id, title: id, planType: "창업 초기 · 사업계획서", createdAt: "2026-10-01T00:00:00Z", updatedAt: "2026-10-01T00:00:00Z", answers: {}, sections: {} })),
    activePlanId: ids[0] ?? null,
  };
}

async function main() {
  const local = storage();
  const session = storage();
  const events = new Map<string, (event: Partial<StorageEvent & PageTransitionEvent>) => void>();
  let reloads = 0;
  Object.assign(globalThis, {
    window: { localStorage: local, location: { reload: () => { reloads++; } }, addEventListener: (name: string, listener: (event: Partial<StorageEvent & PageTransitionEvent>) => void) => events.set(name, listener) },
    localStorage: local,
    sessionStorage: session,
    document: { visibilityState: "visible", addEventListener: () => {} },
  });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { sendBeacon: () => true } });

  // ownerKey 없음 = PLAN_ACCOUNT_LINKING_ENABLED 가 꺼진 운영 응답
  let server: Record<string, unknown> = { ...state(), authenticated: false };
  let reads = 0;
  const writes: PlanState[] = [];
  globalThis.fetch = async (_url, init) => {
    if (init?.method === "PUT") { writes.push(JSON.parse(String(init.body))); return Response.json({ ok: true }); }
    if (init?.method === "DELETE") return Response.json({ ok: true });
    reads++;
    return Response.json(server);
  };

  local.setItem(KEY, JSON.stringify(state("guest-plan")));
  const api = await import("../lib/plan-builder/plan-store");
  let ownerNotifications = 0;
  const unsubscribe = api.subscribePlanOwnerChange(() => { ownerNotifications++; });
  const ownIds = () => api.loadState().plans.filter(plan => !api.isSamplePlan(plan.id)).map(plan => plan.id).sort();
  try {
    await api.hydrateFromServer(false);
    assert.deepEqual(ownIds(), ["guest-plan"], "비회원 저장본은 그대로 남는다");
    assert.equal(local.getItem(ACCOUNT), null, "비회원 저장본에는 계정 표식을 남기지 않는다");

    // 비회원 → 첫 로그인(A): 쓰던 사업을 A 계정으로 이어 준다
    server = { ...state("a-plan"), authenticated: true, accountKey: "account-a" };
    await api.hydrateFromServer(false);
    assert.deepEqual(ownIds(), ["a-plan", "guest-plan"], "첫 로그인은 비회원 사업을 계정으로 이어 준다");
    assert.equal(local.getItem(ACCOUNT), "account-a");
    assert.ok(await api.pushToServer());
    assert.deepEqual(writes.at(-1)?.plans.map(plan => plan.id).sort(), ["a-plan", "guest-plan"]);

    // 로그아웃 없이 B 로 로그인: A 의 사업을 보이지도, 올리지도 않는다
    session.setItem("coach-input:a-plan", "A 가 쓰던 대화");
    // 대화 화면이 잠깐 맡겨 둔 입력 글(띠의 [동의하기]로 다녀올 때 — lib/talk/draft-keep.ts)도 앞 계정의 쓰다 만 글이다
    session.setItem(TALK_DRAFT_KEEP.key, JSON.stringify({ plan: null, text: "A 가 보내려다 만 말", at: 0 }));
    const notificationsBefore = ownerNotifications;
    const writesBefore = writes.length;
    server = { ...state("b-plan"), authenticated: true, accountKey: "account-b" };
    await api.hydrateFromServer();
    assert.deepEqual(ownIds(), ["b-plan"], "A 계정 저장본은 B 계정 화면에 보이지 않는다");
    assert.equal(local.getItem(ACCOUNT), "account-b");
    assert.equal(session.getItem("coach-input:a-plan"), null, "A 의 쓰다 만 대화도 지운다");
    assert.equal(session.getItem(TALK_DRAFT_KEEP.key), null, "A 가 대화 화면에 맡겨 둔 입력 글도 지운다(B 의 입력칸에 들어가지 않게)");
    assert.ok(ownerNotifications > notificationsBefore, "열린 화면은 새 계정으로 다시 불러온다");
    assert.ok(await api.pushToServer());
    assert.ok(writes.slice(writesBefore).every(write => write.plans.every(plan => plan.id === "b-plan")), "A 의 사업이 B 서버에 올라가지 않는다");

    // 표식이 생기기 전에 로그인해 쓰던 저장본 — 누구 것인지 모르니 서버에 있는 사업만 남긴다
    local.removeItem(ACCOUNT);
    local.setItem(KEY, JSON.stringify(state("b-plan", "unknown-plan")));
    await api.hydrateFromServer(false);
    assert.deepEqual(ownIds(), ["b-plan"], "주인을 모르는 옛 저장본의 낯선 사업은 올리지 않는다");
    assert.equal(local.getItem(ACCOUNT), "account-b");

    // 다른 탭이 C 로 로그인해 표식을 바꿨으면 이 탭은 확인 전까지 올리지 않는다
    server = { ...state("c-plan"), authenticated: true, accountKey: "account-c" };
    local.setItem(ACCOUNT, "account-c");
    local.setItem(KEY, JSON.stringify(state("c-plan")));
    const readsBefore = reads;
    assert.ok(await api.pushToServer());
    assert.ok(reads > readsBefore, "계정이 바뀐 탭은 다시 확인한 뒤에야 저장한다");
    assert.deepEqual(writes.at(-1)?.plans.map(plan => plan.id), ["c-plan"]);
    const reloadsBefore = reloads;
    events.get("storage")?.({ key: ACCOUNT, oldValue: "account-c", newValue: "account-d" });
    assert.equal(reloads, reloadsBefore + 1, "다른 탭의 계정 변경은 이 탭을 다시 불러온다");

    // 뒤로 가기로 브라우저가 되살린 화면 — 보관돼 있던 동안에는 위 storage 이벤트를 받지 못했다
    const shown = (persisted: boolean) => events.get("pageshow")?.({ persisted });
    let seen = { reloads, ownerNotifications };
    const untouched = (why: string) => assert.deepEqual({ reloads, ownerNotifications }, seen, why);
    await api.hydrateFromServer(false); // 이 화면이 마지막으로 확인한 계정: account-c
    session.setItem("coach-input:c-plan", "C 가 쓰던 대화");
    shown(true);
    untouched("(나) 계정 표식이 그대로인데 되살아난 화면을 새로 고쳤다");
    assert.equal(session.getItem("coach-input:c-plan"), "C 가 쓰던 대화", "(나) 같은 계정인데 쓰던 대화 입력을 지웠다");
    local.setItem(ACCOUNT, "account-d"); // 보관돼 있던 동안 다른 화면이 D 로 로그인했다
    shown(false);
    untouched("(다) 되살아난 화면이 아닌데(persisted 거짓 — 보통의 화면 열기) 계정 표식을 견줘 새로 고쳤다");
    shown(true);
    assert.equal(reloads, seen.reloads + 1, "(가) 계정 표식이 바뀐 뒤 되살아난 화면이 스스로 새로 고치지 않는다");
    assert.equal(ownerNotifications, seen.ownerNotifications + 1, "(가) 되살아난 화면이 열린 화면(구독자)을 무효로 하지 않는다");
    assert.equal(session.getItem("coach-input:c-plan"), null, "(가) 앞 계정이 쓰던 대화 입력이 되살아난 화면에 남았다");
    // 이 화면이 서버 확인으로 스스로 고쳐 적은 표식은 '바뀐 것'이 아니다 — 확인한 화면은 되살아나도 그대로다(새로 고침을 되풀이하지 않는다)
    server = { ...state("e-plan"), authenticated: true, accountKey: "account-e" };
    await api.hydrateFromServer(false);
    assert.equal(local.getItem(ACCOUNT), "account-e");
    seen = { reloads, ownerNotifications };
    shown(true);
    untouched("이 화면이 방금 확인한 계정인데 되살아날 때 새로 고쳤다");
    // 보관돼 있던 동안 다른 화면에서 로그아웃해 표식이 지워진 것도 바뀐 것이다
    local.removeItem(ACCOUNT);
    shown(true);
    assert.equal(reloads, seen.reloads + 1, "계정 표식이 지워진 뒤 되살아난 화면이 스스로 새로 고치지 않는다");

    // 로그아웃하면 계정 표식도 지운다
    api.clearLocalState();
    assert.equal(local.getItem(ACCOUNT), null);
    // 이 화면에서 로그아웃한 뒤 되살아나도 표식이 그대로(없음)면 새로 고치지 않고, 그 사이 다른 계정이 로그인했으면 새로 고친다
    seen = { reloads, ownerNotifications };
    shown(true);
    untouched("이 화면에서 로그아웃한 그대로인데 되살아날 때 새로 고쳤다");
    local.setItem(ACCOUNT, "account-f");
    shown(true);
    assert.equal(reloads, seen.reloads + 1, "로그아웃한 화면이 보관돼 있던 동안 다른 계정이 로그인했는데 되살아나도 새로 고치지 않는다");
    api.clearLocalState();
    // 대화 화면이 서버에 저장한 새 사업 이름은 같은 탭의 왼쪽 목록에 알린다(예시 사업·빈 이름은 알리지 않는다)
    const notices: Array<{ planId: string; title: string }> = [];
    const offTitle = api.subscribePlanTitle(notice => notices.push({ planId: notice.planId, title: notice.title }));
    api.announcePlanTitle({ planId: "plan_candle", title: "향기로운 캔들 공방", updatedAt: "2026-10-22T01:00:00.000Z" });
    api.announcePlanTitle({ planId: "plan_candle", title: "  ", updatedAt: "2026-10-22T01:00:01.000Z" });
    await new Promise(resolve => setTimeout(resolve, 0));
    offTitle();
    api.announcePlanTitle({ planId: "plan_candle", title: "다른 이름", updatedAt: "2026-10-22T01:00:02.000Z" });
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.deepEqual(notices, [{ planId: "plan_candle", title: "향기로운 캔들 공방" }], "구독을 끊은 뒤에는 알림을 받지 않는다");

    // 서버에 한 번도 묻지 않은 화면(정적 화면 — 예: 설정의 보안 화면)도 같다. 그 화면을 열 때 기기에 있던 표식이 기준이다(없는 확인값과 견줘 되살아날 때마다 새로 고치지 않는다)
    local.setItem(ACCOUNT, "account-g");
    const require = createRequire(import.meta.url);
    const path = require.resolve("../lib/plan-builder/plan-store.ts");
    delete require.cache[path];
    const unasked = require(path) as typeof api; // 새 문서 — 계정 표식 account-g 가 남은 기기에서 열렸고, 서버에 묻지 않았다
    let unaskedNotifications = 0;
    const offUnasked = unasked.subscribePlanOwnerChange(() => { unaskedNotifications++; });
    try {
      const reloadsAtOpen = reloads;
      shown(true);
      assert.equal(reloads, reloadsAtOpen, "서버에 묻지 않은 화면이 계정 표식이 그대로인데 되살아날 때 새로 고쳤다");
      local.setItem(ACCOUNT, "account-h");
      shown(false);
      assert.equal(reloads, reloadsAtOpen, "서버에 묻지 않은 화면이 되살아난 것이 아닌데 새로 고쳤다");
      shown(true);
      assert.equal(reloads, reloadsAtOpen + 1, "서버에 묻지 않은 화면이 계정 표식이 바뀐 뒤 되살아나도 새로 고치지 않는다");
      assert.equal(unaskedNotifications, 1, "서버에 묻지 않은 화면이 되살아날 때 열린 화면을 무효로 하지 않는다");
    } finally { offUnasked(); local.removeItem(ACCOUNT); }
    console.log("plan-account-switch: account switch isolation, guest carry-over, legacy cache, cross-tab, restored-page and title notice assertions passed");
  } finally {
    unsubscribe();
    api.clearLocalState();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
