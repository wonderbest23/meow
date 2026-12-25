import assert from "node:assert/strict";
import { parseBizinfo, parseKStartup, type StartupNotice } from "../lib/startup-info/domain";
import { BIZINFO_CATEGORIES, BIZINFO_URL, KSTARTUP_URL, STARTUP_INFO_RETRY_MS, STARTUP_INFO_TTL_MS, createStartupInfoService, type StartupInfoShared } from "../lib/startup-info/service";
import { STARTUP_INFO_KEEP_MS, STARTUP_INFO_SHAPE, edgeStartupStore } from "../lib/startup-info/shared-store";

/*
 * 창업 정보 공고 — 손님은 정부 사이트를 기다리지 않는다(2026-12-25 운영에서 잼: 열 때마다 8~9초. 받아 둔 것이 서버 하나의 메모리에만 있어, 서버가 여럿인 운영에서는 손님마다 새로 받았다)
 *   가) 한 서버가 받아 두면 다른 서버는 바깥을 부르지 않고 바로 답한다
 *   나) 6시간이 지나도 지난 목록을 바로 주고, 새것은 뒤에서 한 번만 받는다(응답이 끝나도 이어지게 맡긴다)
 *   다) 사흘보다 묵은 것만 있으면 새것을 기다린다 · 마감이 지난 공고는 보관함에서 와도 나가지 않는다
 *   라) 보관함이 없거나 고장이거나 모양이 달라도 예전처럼 새로 받아 답한다
 *   마) 실패한 분야가 보관함의 성한 분야를 지우지 않고, 실패 뒤 쉬는 시간도 같이 지킨다
 *   바) 앞 손님이 떠나 받던 일이 끊겨도 다음 손님이 끝없이 기다리지 않는다
 *   사) 보관함에는 열쇠 · 주소 쿼리가 없고, 공고의 칸이 바뀌면 보관함 이름도 바뀐다
 */
const KEY_A = "synthetic-key-a", KEY_B = "synthetic-key-b", START = Date.parse("2026-12-25T03:00:00Z"), DAY = 86_400_000;
const ymd = (time: number) => new Date(time + 9 * 3_600_000).toISOString().slice(0, 10).replaceAll("-", "");
const kRow = (over: Record<string, unknown> = {}) => ({ pbanc_sn: 1, biz_pbanc_nm: "예비창업자 모집", pbanc_ntrp_nm: "창업진흥원", supt_regin: "전국", supt_biz_clsfc: "사업화", aply_trgt: "일반인", biz_enyy: "예비창업자", pbanc_rcpt_bgng_dt: ymd(START - 5 * DAY), pbanc_rcpt_end_dt: ymd(START + 30 * DAY), pbanc_ctnt: "창업 지원", detl_pg_url: "https://www.k-startup.go.kr/web/contents/bizpbanc-ongoing.do?schM=view&pbancSn=1", rcrt_prgs_yn: "Y", ...over });
const bRow = (category: string) => ({ pblancId: `PBLN_${category}`, pblancNm: `분야 ${category} 지원사업`, jrsdInsttNm: "중소벤처기업부", pldirSportRealmLclasCodeNm: "창업", trgetNm: "중소기업", reqstBeginEndDe: `${ymd(START - 5 * DAY)} ~ ${ymd(START + 30 * DAY)}`, bsnsSumryCn: "지원", pblancUrl: `https://www.bizinfo.go.kr/web/lay1/bbs/S1T122C128/AS/74/view.do?pblancId=PBLN_${category}` });
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
const mode = { kind: "live" as const, keys: { kstartup: KEY_A, bizinfo: KEY_B } };
const ALL = 1 + BIZINFO_CATEGORIES.length;

/** 정부 사이트 흉내 — 부른 수를 세고, 막아 두거나(hang) 고장 낼(down) 수 있다 */
function world() {
  const state = { calls: 0, hang: false, gate: null as Promise<unknown> | null, down: (url: string) => (void url, false), title: "예비창업자 모집", end: START + 30 * DAY };
  const fetch = (async (input: RequestInfo | URL) => {
    const url = String(input); state.calls++;
    if (state.hang) return new Promise<Response>(() => undefined);
    if (state.gate) await state.gate;
    if (state.down(url)) return new Response("x", { status: 503 });
    if (url.startsWith(KSTARTUP_URL)) return json({ totalCount: 1, data: [kRow({ biz_pbanc_nm: state.title, pbanc_rcpt_end_dt: ymd(state.end) })] });
    assert.ok(url.startsWith(BIZINFO_URL)); return json({ jsonArray: [bRow(new URL(url).searchParams.get("searchLclasId")!)] });
  }) as typeof globalThis.fetch;
  return Object.assign(state, { fetch });
}
/** 여러 서버가 같이 쓰는 보관함 흉내 — 글로 바꿔 넣고 꺼낸다(진짜처럼 물건이 그대로 이어지지 않게) */
function box() { const state = { text: null as string | null, writes: 0 }; const store: StartupInfoShared = { async read() { return state.text === null ? null : JSON.parse(state.text); }, async write(value) { state.text = JSON.stringify(value); state.writes++; } }; return Object.assign(state, { store }); }
const soon = <T,>(work: Promise<T>, why: string) => Promise.race([work, new Promise<never>((_, fail) => setTimeout(() => fail(new Error(`기다리게 했다: ${why}`)), 400).unref())]);
const titles = (result: { ok: boolean; notices?: StartupNotice[] }) => (result.notices ?? []).map((item) => item.title);

const main = async () => {
process.exitCode = 1; // 끝까지 가야 0 — 멈춘 채 조용히 끝나면 실패다
const warn = console.warn; console.warn = () => undefined;
try {
  let clock = START; const now = () => clock, behind: Promise<unknown>[] = [], keepAlive = (work: Promise<unknown>) => { behind.push(work); }, settle = () => Promise.all(behind.splice(0));
  const server = (site: ReturnType<typeof world>, shared: StartupInfoShared | null, extra: { waitMs?: number } = {}) => createStartupInfoService({ mode, fetch: site.fetch, now, shared, keepAlive, ...extra });

  // 가) 다른 서버는 바깥을 부르지 않는다
  const site = world(), shelf = box(), first = await server(site, shelf.store).load(); await settle();
  assert.ok(first.ok && first.notices.length === ALL); assert.equal(site.calls, ALL); assert.equal(shelf.writes, 1);
  site.hang = true;
  const other = await soon(server(site, shelf.store).load(), "보관함에 있는데 정부 사이트를 불렀다");
  assert.equal(site.calls, ALL, "새로 켜진 서버가 다시 받았다"); assert.deepEqual(other, first, "보관함을 거쳐도 같은 답(받은 때도)");

  // 나) 6시간 뒤 — 정부 사이트가 멈춰 있어도 바로 답하고, 뒤에서 한 번만
  clock += STARTUP_INFO_TTL_MS + 1;
  const late = server(site, shelf.store), both = await soon(Promise.all([late.load(), late.load()]), "지난 목록이 있는데 새것을 기다렸다");
  assert.deepEqual(both[0], first); assert.deepEqual(both[1], first); assert.ok(site.calls > ALL && site.calls <= ALL * 2, "뒤에서 한 번만 받는다"); assert.equal(behind.length, 1, "응답이 끝나도 이어지게 맡긴다 — 한 번만"); behind.length = 0;
  site.hang = false; site.title = "새로 올라온 공고";
  const next = server(site, shelf.store); assert.deepEqual(await next.load(), first); await settle();
  for (const [who, result] of [["그 서버", await next.load()], ["다른 서버", await server(site, shelf.store).load()]] as const) assert.ok(titles(result).includes("새로 올라온 공고") && result.ok && result.fetchedAt === new Date(clock).toISOString(), `${who}: 다음 손님은 새것을 본다`);

  // 다) 사흘보다 묵으면 기다린다 · 그 사이 마감이 지난 공고는 뺀다
  assert.equal(STARTUP_INFO_KEEP_MS, 3 * DAY);
  const old = world(), oldShelf = box(); old.title = "곧 마감"; old.end = clock + DAY; await server(old, oldShelf.store).load(); await settle();
  clock += 2 * DAY; const between = await server(old, oldShelf.store).load(); behind.length = 0;
  assert.ok(between.ok && between.notices.length === ALL - 1 && !titles(between).includes("곧 마감"), "마감이 지난 공고가 보관함에서 나왔다");
  const older = world(), olderShelf = box(); await server(older, olderShelf.store).load(); await settle(); clock += STARTUP_INFO_KEEP_MS + 1; older.title = "사흘 뒤 새 공고"; older.end = clock + 9 * DAY;
  assert.ok(titles(await server(older, olderShelf.store).load()).includes("사흘 뒤 새 공고"), "사흘 넘게 묵은 목록을 새것처럼 주었다"); await settle();

  // 라) 보관함이 없거나 · 고장이거나 · 답이 없거나 · 모양이 달라도
  const fine = async (name: string, store: StartupInfoShared | null) => { const place = world(); place.end = clock + 9 * DAY; const result = await soon(server(place, store, { waitMs: 300 }).load(), name); assert.ok(result.ok && place.calls === ALL, `${name}: 새로 받지 않았다`); await soon(settle(), `${name}: 뒤에서 멈췄다`); };
  const broken = async () => { throw new Error("x"); };
  await fine("보관함 없음", null); await fine("읽기 고장", { read: broken, write: async () => undefined }); await fine("쓰기 고장", { read: async () => null, write: broken });
  for (const junk of ["글", 7, [], {}, { units: null }, { units: { kstartup: { at: "어제", notices: [] } }, nextTryAt: 0 }, { units: { kstartup: { at: clock, notices: [{ id: 1 }] } }, nextTryAt: 0 }, { units: { kstartup: { at: clock + 9 * DAY, notices: [] } }, nextTryAt: 0 }, { units: { "bizinfo:99": { at: clock, notices: [] } }, nextTryAt: clock * 2 }]) await fine(`모양이 다름 ${JSON.stringify(junk).slice(0, 60)}`, { read: async () => junk, write: async () => undefined });
  const silent = world(); silent.end = clock + 9 * DAY;
  assert.ok((await Promise.race([server(silent, { read: () => new Promise(() => undefined), write: async () => undefined }).load(), new Promise<never>((_, fail) => setTimeout(() => fail(new Error("보관함이 답하지 않자 끝없이 기다렸다")), 3_000).unref())])).ok); behind.length = 0;

  // 마) 실패한 분야가 성한 것을 지우지 않는다 · 쉬는 시간도 같이
  const half = world(), halfShelf = box(); half.end = clock + 9 * DAY; await server(half, halfShelf.store).load(); await settle();
  clock += STARTUP_INFO_TTL_MS + 1; half.down = (url) => url.startsWith(BIZINFO_URL); await server(half, halfShelf.store).load(); await settle();
  const seen = half.calls, kept = await server(half, halfShelf.store).load(); await settle();
  assert.ok(kept.ok && kept.notices.length === ALL, "실패한 분야의 지난 공고가 사라졌다"); assert.equal(half.calls, seen, "실패 직후인데 다른 서버가 또 불렀다");
  clock += STARTUP_INFO_RETRY_MS + 1; half.down = () => false; await server(half, halfShelf.store).load(); await settle(); assert.ok(half.calls > seen, "쉬는 시간이 지나도 다시 받지 않는다");
  // 받는 사이 다른 서버가 더 온전한 것을 넣었으면 지우지 않는다
  const poor = world(), rich = world(), race = box(); poor.end = rich.end = clock + 9 * DAY; poor.down = (url) => url.startsWith(BIZINFO_URL);
  let open = () => {}; poor.gate = new Promise<void>((go) => { open = go; }); const slow = server(poor, race.store).load();
  await server(rich, race.store).load(); await behind.at(-1); open(); await slow; await settle();
  assert.equal(Object.keys((await race.store.read() as { units: object }).units).length, ALL, "덜 받은 서버가 온전한 목록을 덮어썼다");
  const nothing = world(), emptyShelf = box(); nothing.down = () => true; assert.deepEqual(await server(nothing, emptyShelf.store).load(), { ok: false }); await settle(); assert.equal(emptyShelf.writes, 0, "아무것도 못 받았는데 보관했다");

  // 바) 받던 일이 끊겨도
  const cut = world(); cut.end = clock + 9 * DAY; cut.hang = true; const lone = server(cut, null, { waitMs: 60 });
  assert.deepEqual(await soon(lone.load(), "받던 일이 끊기자 끝없이 기다렸다"), { ok: false }); cut.hang = false; clock += 60_000; behind.length = 0;
  assert.ok((await soon(lone.load(), "끊긴 일에 다음 손님까지 묶였다")).ok);

  // 사) 보관함의 내용과 이름
  assert.ok(shelf.text && !shelf.text.includes(KEY_A) && !shelf.text.includes(KEY_B) && !/serviceKey|crtfcKey/.test(shelf.text), "보관함에 열쇠가 들어갔다");
  for (const notice of [...parseKStartup({ data: [kRow()] })!, ...parseBizinfo({ jsonArray: [bRow("06")] })!]) assert.equal(Object.keys(notice).sort().join("."), STARTUP_INFO_SHAPE, "공고의 칸이 바뀌었다 — STARTUP_INFO_SHAPE 도 바꿔야 앞 판이 넣은 목록을 읽지 않는다");
  const kept2 = new Map<string, Response>(), edge = edgeStartupStore({ default: { async match(key: string) { return kept2.get(key)?.clone(); }, async put(key: string, value: Response) { kept2.set(key, value); } } })!;
  assert.equal(await edge.read(), null); await edge.write({ units: {}, nextTryAt: 5 }); assert.deepEqual(await edge.read(), { units: {}, nextTryAt: 5 });
  const [[name, saved]] = [...kept2]; assert.ok(name.startsWith("https://oneulstart.com/") && name.includes(STARTUP_INFO_SHAPE) && !/key/i.test(name)); assert.equal(saved.headers.get("cache-control"), `public, max-age=${STARTUP_INFO_KEEP_MS / 1000}`);
  assert.equal(edgeStartupStore(undefined), null, "보관함이 없는 곳(개발 · 시험)에서는 없는 대로"); assert.equal(edgeStartupStore({}), null);
} finally { console.warn = warn; }
process.exitCode = 0; console.log("rule-startup-info-fast ok");
};
void main();
