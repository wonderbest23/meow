import { getServerSupabase } from "../persistence";
import { notifyOperator } from "../ops-alerts";
import { DOMAIN_REGISTERING_PRODUCT_NAMES } from "../payments/domain";
import { changeOrderRecord } from "../payments/order-record";
import { refundAsked } from "../payments/refund-requests";
import { markDomainRegistered } from "../payments/plan-orders";
import { readDomainRequest, registrantContact, type DomainRegistrant } from "./domain-purchase";
import { startRegisteredDomainConnection } from "./domain-auto-connect";

/*
 * 도메인 구매 자동화 — Cloudflare Registrar API(공개 문서, 2026 베타).
 *
 * 결제가 끝나면(결제 복귀·결과 확인) 바로 확인(domain-check) → 등록(registrations, 비동기) 을 보내고,
 * 5분 예약 실행이 등록 상태(registration-status)를 확인해 끝나면 '등록 완료' 표시 + 홈페이지 연결 + 사장님 알림까지 한다.
 * 운영자가 가비아에서 손으로 사던 일을 .com 부터 없앤다.
 *
 * - API 로 되는 확장자만: 지금은 .com. .kr·.co.kr 은 Cloudflare 가 팔지 않아 예전처럼 운영자가 손으로(메일 알림 그대로)
 * - 프리미엄 도메인·등록 불가·API 미지원·오류는 자동으로 하지 않고 운영자에게 '손으로 처리' 메일
 * - 등록인은 결제 화면에서 받은 이용자(명의자) 정보 — 약관의 '이용자 명의 등록' 그대로. 명의자 정보가 없는 옛 주문은 손으로
 * - 같은 주문은 한 번만: 주문의 domainRequest.auto 에 진행 상태를 남기고, 이미 있으면 다시 보내지 않는다
 *
 * 환경 변수: CLOUDFLARE_REGISTRAR_TOKEN(Registrar write 권한 API 토큰), CLOUDFLARE_REGISTRAR_ACCOUNT_ID
 * Cloudflare 대시보드에서 결제수단·기본 등록인 연락처·등록 약관 동의가 먼저 돼 있어야 한다.
 */

export { REGISTRAR_API_TLDS, registrarConfig, registrarSupports, type RegistrarConfig } from "./registrar-config";
import { registrarConfig, registrarSupports, type RegistrarConfig } from "./registrar-config";
export type AutoRegistrationState = "checking" | "in_progress" | "succeeded" | "manual";
export type AutoRegistration = { state: AutoRegistrationState; at: string; reason?: string; cost?: string; autoRenewOff?: boolean };

type Fetch = typeof fetch;

const base = (config: RegistrarConfig) => `https://api.cloudflare.com/client/v4/accounts/${config.accountId}/registrar`;
const authHeaders = (config: RegistrarConfig) => ({ Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" });

export type CheckResult = { registrable: boolean; premium: boolean; reason: string; cost: string };

export async function checkDomain(config: RegistrarConfig, domain: string, fetcher: Fetch = fetch): Promise<CheckResult | null> {
  const response = await fetcher(`${base(config)}/domain-check`, { method: "POST", headers: authHeaders(config), body: JSON.stringify({ domains: [domain] }) });
  const body = await response.json().catch(() => null) as { success?: boolean; result?: { domains?: Array<{ name?: string; registrable?: boolean; tier?: string; reason?: string; pricing?: { currency?: string; registration_cost?: string } }> } } | null;
  const item = body?.result?.domains?.find((entry) => entry.name === domain);
  if (!response.ok || !body?.success || !item) return null;
  return { registrable: item.registrable === true, premium: item.tier === "premium", reason: item.reason ?? "", cost: item.pricing ? `${item.pricing.registration_cost ?? "?"} ${item.pricing.currency ?? ""}`.trim() : "" };
}

export type RegistrationState = "in_progress" | "succeeded" | "failed" | "action_required" | "blocked" | "unknown";

function readState(body: unknown): RegistrationState {
  const state = (body as { result?: { state?: string } } | null)?.result?.state;
  return state === "in_progress" || state === "succeeded" || state === "failed" || state === "action_required" || state === "blocked" ? state : "unknown";
}

/** 등록 요청 — 응답을 오래 기다리지 않게 비동기(Prefer: respond-async)로. 결과는 예약 실행이 확인한다 */
export async function registerDomain(config: RegistrarConfig, domain: string, owner: { registrant: DomainRegistrant; email: string }, fetcher: Fetch = fetch): Promise<RegistrationState> {
  const response = await fetcher(`${base(config)}/registrations`, {
    method: "POST", headers: { ...authHeaders(config), Prefer: "respond-async" },
    body: JSON.stringify({ domain_name: domain, auto_renew: true, privacy_mode: "redaction", contacts: { registrant: registrantContact(owner.registrant, owner.email) } }),
  });
  const body = await response.json().catch(() => null);
  if (response.status === 201 || response.status === 200 || response.status === 202) return readState(body) === "unknown" ? (response.status === 202 ? "in_progress" : "succeeded") : readState(body);
  // 응답 본문을 통째로 남기지 않는다(명의자 이름·연락처가 되돌아올 수 있다) — 오류 코드만
  const errors = Array.isArray((body as { errors?: unknown } | null)?.errors) ? (body as { errors: Array<{ code?: unknown; message?: unknown }> }).errors : [];
  console.error("[domain-registrar] register rejected", response.status, JSON.stringify(errors.map(error => error.code ?? String(error.message ?? "").slice(0, 60))));
  return "failed";
}

export async function registrationStatus(config: RegistrarConfig, domain: string, fetcher: Fetch = fetch): Promise<RegistrationState> {
  const response = await fetcher(`${base(config)}/registrations/${encodeURIComponent(domain)}/registration-status`, { headers: authHeaders(config) });
  if (!response.ok) return "unknown";
  return readState(await response.json().catch(() => null));
}

/*
 * 자동 갱신 켜고 끄기 — 등록은 auto_renew 로 해 두는데(갱신 API 가 아직 없다), 환불했거나 1년 갱신 결제가 없으면
 * Cloudflare 가 우리 결제수단으로 계속 갱신했다 → 환불 때·만료 30일 전까지 갱신 결제가 없을 때 끈다.
 */
export async function setAutoRenew(config: RegistrarConfig, domain: string, autoRenew: boolean, fetcher: Fetch = fetch): Promise<boolean> {
  const response = await fetcher(`${base(config)}/registrations/${encodeURIComponent(domain)}`, { method: "PATCH", headers: authHeaders(config), body: JSON.stringify({ auto_renew: autoRenew }) });
  if (!response.ok) console.error("[domain-registrar] auto_renew update failed", domain, response.status);
  return response.ok;
}

/* ── 주문에 진행 상태 남기기 ── */

type OrderRow = { order_id: string; opportunity: Record<string, unknown> | null; amount?: number; customer_email?: string | null };

async function loadOrder(orderId: string): Promise<OrderRow | null> {
  const supabase = getServerSupabase();
  if (!supabase) return null;
  const { data, error } = await supabase.from("payment_orders").select("order_id, opportunity, amount, customer_email")
    .eq("order_id", orderId).in("order_name", [...DOMAIN_REGISTERING_PRODUCT_NAMES]).eq("status", "done").maybeSingle();
  if (error) throw error;
  return (data as OrderRow | null) ?? null;
}

async function saveAuto(order: OrderRow, auto: AutoRegistration): Promise<void> {
  const next = await changeOrderRecord(getServerSupabase()!, order.order_id, record => ({ ...record, domainRequest: { ...(record.domainRequest as Record<string, unknown> | undefined), auto } }));
  if (next) order.opportunity = next;
}

/* 자동 등록을 이 실행이 맡는다 — 결제 복귀와 결과 확인이 동시에 와도 한쪽만 true(같은 도메인을 두 번 등록하지 않게). 그 사이 운영자가 주소를 비웠으면 맡지 않는다 */
async function claimAuto(order: OrderRow, auto: AutoRegistration): Promise<boolean> {
  const domain = (order.opportunity?.domainRequest as { domain?: unknown } | undefined)?.domain;
  const next = await changeOrderRecord(getServerSupabase()!, order.order_id, record => {
    const request = record.domainRequest as Record<string, unknown> | undefined;
    return !request || request.auto || request.domain !== domain ? null : { ...record, domainRequest: { ...request, auto } };
  });
  if (!next) return false;
  order.opportunity = next;
  return true;
}

export function readAuto(opportunity: Record<string, unknown> | null | undefined): AutoRegistration | null {
  const auto = (opportunity?.domainRequest as { auto?: AutoRegistration } | undefined)?.auto;
  return auto && typeof auto.state === "string" ? auto : null;
}

async function handOver(order: OrderRow, domain: string, reason: string) {
  await saveAuto(order, { state: "manual", at: new Date().toISOString(), reason });
  await notifyOperator(`도메인 자동 등록을 못 했습니다 — 손으로 처리: ${domain}`, [
    `주문번호: ${order.order_id}`, `도메인: ${domain}`, `이유: ${reason}`, "",
    "등록업체에서 직접 등록한 뒤 /admin/domains 에서 '등록 완료'를 눌러 주세요(연결과 사장님 알림은 그때 자동).",
  ]);
}

/*
 * 새로 산 .com 은 우리 Cloudflare 계정의 존(zone)으로 생긴다. 손으로 할 때는 운영자가 www CNAME 을 넣었는데
 * 자동 등록에서는 아무도 넣지 않아, '연결을 시작했어요' 문자가 가도 주소가 열리지 않을 뻔했다 → 여기서 넣는다.
 * 토큰에 'Zone - DNS - Edit' 권한이 필요하다(없으면 운영자에게 넣을 레코드를 그대로 알려 준다).
 */
export type DnsResult = "ok" | "zone_pending" | "forbidden" | "failed";

export async function ensureWwwRecord(config: RegistrarConfig, domain: string, target: string, fetcher: Fetch = fetch): Promise<DnsResult> {
  const api = "https://api.cloudflare.com/client/v4";
  const zones = await fetcher(`${api}/zones?name=${encodeURIComponent(domain)}&account.id=${config.accountId}`, { headers: authHeaders(config) });
  if (zones.status === 401 || zones.status === 403) return "forbidden";
  const zoneBody = await zones.json().catch(() => null) as { result?: Array<{ id?: string }> } | null;
  const zoneId = zoneBody?.result?.[0]?.id;
  if (!zones.ok) return "failed";
  if (!zoneId) return "zone_pending";
  const name = `www.${domain}`;
  const existing = await fetcher(`${api}/zones/${zoneId}/dns_records?type=CNAME&name=${encodeURIComponent(name)}`, { headers: authHeaders(config) });
  if (existing.status === 401 || existing.status === 403) return "forbidden";
  const records = await existing.json().catch(() => null) as { result?: Array<{ content?: string }> } | null;
  if (records?.result?.some((record) => record.content === target)) return "ok";
  const created = await fetcher(`${api}/zones/${zoneId}/dns_records`, {
    method: "POST", headers: authHeaders(config),
    body: JSON.stringify({ type: "CNAME", name, content: target, proxied: false, ttl: 1, comment: "oneulstart homepage" }),
  });
  if (created.status === 401 || created.status === 403) return "forbidden";
  return created.ok ? "ok" : "failed";
}

async function finish(order: OrderRow, domain: string, config: RegistrarConfig, fetcher: Fetch = fetch): Promise<"done" | "waiting"> {
  const target = process.env.CLOUDFLARE_SAAS_CNAME_TARGET?.trim() || "connect.oneulstart.com";
  const dns = await ensureWwwRecord(config, domain, target, fetcher).catch(() => "failed" as const);
  const auto = readAuto(order.opportunity);
  // 등록 직후엔 존이 아직 안 보일 수 있다 — 한 시간까지는 다음 예약 실행에서 다시
  if (dns === "zone_pending" && auto && Date.now() - Date.parse(auto.at) < 3_600_000) return "waiting";
  await saveAuto(order, { ...(auto ?? { at: new Date().toISOString() }), state: "succeeded", at: new Date().toISOString() });
  await markDomainRegistered(order.order_id);
  const connection = await startRegisteredDomainConnection(order.order_id);
  const warnings = [
    ...(dns === "ok" ? [] : [`DNS 레코드를 넣지 못함(${dns}) — Cloudflare 대시보드 → ${domain} → DNS 에 CNAME www → ${target} (프록시 끔) 을 추가해 주세요.${dns === "forbidden" ? " API 토큰에 'Zone - DNS - Edit' 권한을 더하면 다음부터 자동입니다." : ""}`]),
    ...(connection.warning ? [`연결: ${connection.warning}`] : []),
  ];
  if (warnings.length) await notifyOperator(`도메인 등록 완료, 확인 필요: ${domain}`, [`주문번호: ${order.order_id}`, ...warnings]);
  return "done";
}

export type AutoRegisterResult = { started: boolean; state?: AutoRegistrationState | RegistrationState; reason?: string };

/**
 * 결제 직후 — 이 주문을 자동 등록할 수 있으면 시작한다. 던지지 않는다(결제 결과 화면을 막지 않게).
 * 자동이 꺼져 있거나 .kr 같은 확장자면 아무것도 하지 않는다(운영자 메일은 기존 알림이 보낸다).
 */
export async function startAutoRegistration(orderId: string, deps: { config?: RegistrarConfig | null; fetcher?: Fetch } = {}): Promise<AutoRegisterResult> {
  const config = deps.config === undefined ? registrarConfig() : deps.config;
  if (!config) return { started: false, reason: "REGISTRAR_OFF" };
  try {
    const order = await loadOrder(orderId);
    const request = readDomainRequest(order?.opportunity?.domainRequest);
    if (!order || !request || request.status === "registered") return { started: false, reason: "NOT_PENDING" };
    if (!registrarSupports(request.domain)) return { started: false, reason: "TLD_MANUAL" };
    if (readAuto(order.opportunity)) return { started: false, reason: "ALREADY_STARTED" };
    // 환불을 요청한 주문 — 전액 돌려드릴 주문의 도메인을 우리 돈으로 등록하지 않는다. 맡은 표시도 남기지 않아, 요청이 거절되면 그때 다시 시작한다(app/api/admin/refunds). 그 시작을 놓치면 5분 실행이 이어받거나 운영자에게 넘긴다
    if (await refundAsked(orderId)) return { started: false, reason: "REFUND_ASKED" };
    // 갱신 결제 — 새로 등록하지 않는다. Cloudflare 자동 갱신을 켜 두고(만료 전 꺼 뒀을 수 있다) 등록 완료로만 표시
    if (request.renewal) {
      if (!(await claimAuto(order, { state: "checking", at: new Date().toISOString() }))) return { started: false, reason: "ALREADY_STARTED" };
      const renewed = await setAutoRenew(config, request.domain, true, deps.fetcher).catch(() => false);
      if (!renewed) { await handOver(order, request.domain, "갱신 결제 — Cloudflare 자동 갱신을 켜지 못함, 대시보드에서 자동 갱신 확인"); return { started: false, state: "manual" }; }
      await saveAuto(order, { state: "succeeded", at: new Date().toISOString(), reason: "갱신 — Cloudflare 자동 갱신 켬" });
      await markDomainRegistered(order.order_id);
      return { started: false, reason: "RENEWAL" };
    }
    // 이용자 명의로만 등록한다 — 명의자 정보·이메일이 없으면(옛 주문) 운영자가 받아서 손으로
    const email = order.customer_email?.trim() ?? "";
    // 먼저 이 실행이 맡는다 — 동시에 온 다른 실행은 여기서 멈춰 '손으로 처리' 메일도 한 번만 간다
    if (!(await claimAuto(order, { state: "checking", at: new Date().toISOString() }))) return { started: false, reason: "ALREADY_STARTED" };
    if (!request.registrant || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { await handOver(order, request.domain, "명의자 정보 또는 이메일이 없음 — 사장님께 받아 주세요"); return { started: false, state: "manual" }; }
    const check = await checkDomain(config, request.domain, deps.fetcher);
    if (!check) { await handOver(order, request.domain, "등록 가능 여부를 확인하지 못함(API 오류)"); return { started: false, state: "manual" }; }
    if (!check.registrable) { await handOver(order, request.domain, `등록 불가${check.reason ? ` (${check.reason})` : " — 이미 누가 등록했을 수 있음"}`); return { started: false, state: "manual" }; }
    if (check.premium) { await handOver(order, request.domain, `프리미엄 도메인(${check.cost}) — 결제 금액 확인 필요`); return { started: false, state: "manual" }; }
    const state = await registerDomain(config, request.domain, { registrant: request.registrant, email }, deps.fetcher);
    if (state === "succeeded") { await saveAuto(order, { state: "in_progress", at: new Date().toISOString(), cost: check.cost }); await finish(order, request.domain, config, deps.fetcher); return { started: true, state }; }
    if (state === "in_progress" || state === "unknown") { await saveAuto(order, { state: "in_progress", at: new Date().toISOString(), cost: check.cost }); return { started: true, state: "in_progress" }; }
    await handOver(order, request.domain, `등록 요청 거절(${state})`);
    return { started: false, state: "manual" };
  } catch (error) {
    console.error("[domain-registrar] start failed", orderId, error);
    return { started: false, reason: "ERROR" };
  }
}

/** 5분 예약 실행 — 진행 중인 자동 등록을 확인해 끝난 것은 연결까지, 실패는 운영자에게 */
export async function pollAutoRegistrations(deps: { config?: RegistrarConfig | null; fetcher?: Fetch } = {}): Promise<{ checked: number; done: number; manual: number }> {
  const config = deps.config === undefined ? registrarConfig() : deps.config;
  const supabase = getServerSupabase();
  const result = { checked: 0, done: 0, manual: 0 };
  if (!config || !supabase) return result;
  // 홈페이지 제작은 결제하고 한참 뒤(공개한 뒤)에 주소를 정한다 — 결제한 때가 아니라 마지막으로 바뀐 때로 반년을 보고, 때는 주소를 정한 때로 센다
  const since = new Date(Date.now() - 180 * 86_400_000).toISOString();
  const { data, error } = await supabase.from("payment_orders").select("order_id, opportunity, amount, customer_email, created_at")
    .in("order_name", [...DOMAIN_REGISTERING_PRODUCT_NAMES]).eq("status", "done").gte("updated_at", since).limit(500);
  if (error) throw error;
  for (const row of (data ?? []) as Array<OrderRow & { created_at?: string }>) {
    const auto = readAuto(row.opportunity);
    const request = readDomainRequest(row.opportunity?.domainRequest);
    if (!request || request.status === "registered") continue;
    /*
     * 결제는 끝났는데 자동 등록 표시가 없는 주문 — 결제 직후 시작이 DB 오류로 표시 전에 멈췄거나 결제 확정 경로가 주문을
     * 못 읽어 시작하지 못한 경우다. 예전엔 여기서 건너뛰어 카드 결제만 되고 등록은 영영 안 됐다(운영자 메일은 '자동 등록 중').
     * 결제(제작은 주소를 정한 때) 10분 뒤부터 이틀 안이면 다시 시작한다. 이틀이 지나면 사람이 이미 손댔을 수 있어 저절로 등록하지 않고
     * 운영자에게 한 번 넘긴다 — 말없이 건너뛰면 돈을 낸 손님의 도메인이 아무도 모르게 멈춘다(2026-12-29 독립 대조). 환불 답을 기다리는 주문은 그대로 둔다.
     */
    if (!auto) {
      const age = Date.now() - Date.parse(request.requestedAt ?? row.created_at ?? "");
      if (!registrarSupports(request.domain) || !(age >= 10 * 60_000)) continue;
      const waiting = await refundAsked(row.order_id).catch(error => { console.error("[domain-registrar] refund check failed", row.order_id, error); return true; });
      if (waiting) continue;
      result.checked++;
      if (age > 2 * 86_400_000) {
        if (!(await claimAuto(row, { state: "checking", at: new Date().toISOString() }))) continue;
        await handOver(row, request.domain, "이틀이 지나도록 자동 등록이 시작되지 않음 — 이미 등록했는지 확인하고, 아니면 직접 등록");
        result.manual++;
        continue;
      }
      console.warn("[domain-registrar]", JSON.stringify({ event: "start_missed", orderId: row.order_id }));
      const started = await startAutoRegistration(row.order_id, deps);
      if (started.state === "manual") result.manual++;
      continue;
    }
    // 'checking' 에서 멈춘 것(응답 뒤 실행이 끊김·API 예외) — 30분 지나면 등록이 나갔는지 확인해 이어서 하거나 사람에게
    if (auto.state === "checking") {
      if (Date.now() - Date.parse(auto.at) < 30 * 60_000 || request.renewal) continue;
      result.checked++;
      const stuck = await registrationStatus(config, request.domain, deps.fetcher);
      if (stuck === "succeeded") { if ((await finish(row, request.domain, config, deps.fetcher)) === "done") result.done++; }
      else if (stuck === "in_progress") await saveAuto(row, { ...auto, state: "in_progress", at: new Date().toISOString() });
      else { await handOver(row, request.domain, stuck === "unknown" ? "자동 등록이 중간에 멈춤 — 등록 요청이 나갔는지 Cloudflare 대시보드에서 확인" : `등록 ${stuck}`); result.manual++; }
      continue;
    }
    if (auto.state !== "in_progress") continue;
    result.checked++;
    const state = await registrationStatus(config, request.domain, deps.fetcher);
    if (state === "succeeded") { if ((await finish(row, request.domain, config, deps.fetcher)) === "done") result.done++; }
    else if (state === "failed" || state === "action_required" || state === "blocked") { await handOver(row, request.domain, `등록 ${state}`); result.manual++; }
    // 하루가 넘도록 진행 중이면 사람이 본다
    else if (Date.now() - Date.parse(auto.at) > 86_400_000) { await handOver(row, request.domain, "하루 넘게 진행 중"); result.manual++; }
  }
  await turnOffLapsedAutoRenew(config, deps.fetcher).catch((error) => console.error("[domain-registrar] lapse check failed", error));
  return result;
}

/** 자동 등록한 .com 중 1년이 다 돼 가는데(335일) 같은 주소의 갱신 결제가 없으면 자동 갱신을 끄고 운영자에게 알린다 */
async function turnOffLapsedAutoRenew(config: RegistrarConfig, fetcher: Fetch = fetch) {
  const supabase = getServerSupabase();
  if (!supabase) return;
  const since = new Date(Date.now() - 500 * 86_400_000).toISOString();
  const { data, error } = await supabase.from("payment_orders").select("order_id, opportunity, amount, customer_email, created_at")
    .in("order_name", [...DOMAIN_REGISTERING_PRODUCT_NAMES]).eq("status", "done").gte("updated_at", since).limit(500);
  if (error) throw error;
  const rows = (data ?? []) as Array<OrderRow & { created_at: string }>;
  for (const row of rows) {
    const auto = readAuto(row.opportunity);
    const request = readDomainRequest(row.opportunity?.domainRequest);
    if (!request || auto?.state !== "succeeded" || auto.autoRenewOff || !registrarSupports(request.domain)) continue;
    if (Date.now() - Date.parse(request.requestedAt ?? row.created_at) < 335 * 86_400_000) continue;
    const renewedLater = rows.some((other) => other.order_id !== row.order_id && Date.parse(other.created_at) > Date.parse(row.created_at) && readDomainRequest(other.opportunity?.domainRequest)?.domain === request.domain);
    if (renewedLater) continue;
    const off = await setAutoRenew(config, request.domain, false, fetcher).catch(() => false);
    await saveAuto(row, { ...auto, autoRenewOff: off });
    await notifyOperator(off ? `도메인 자동 갱신 끔(갱신 결제 없음): ${request.domain}` : `도메인 자동 갱신을 끄지 못함 — 직접 확인: ${request.domain}`, [
      `주문번호: ${row.order_id}`, `결제일: ${row.created_at.slice(0, 10)} — 1년이 다 돼 가는데 같은 주소의 갱신 결제가 없어요.`,
      off ? "사장님이 갱신 결제를 하면 자동 갱신을 다시 켭니다." : "Cloudflare 대시보드 → 도메인 등록 → 이 주소의 자동 갱신을 꺼 주세요(안 끄면 우리 카드로 갱신됩니다).",
    ]);
  }
}

