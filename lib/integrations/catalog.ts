/*
 * 바깥 연동 표 — 한 줄 = 한 업체(설계 docs/연동-펀딩-설계-2026-12-08.md 6-1 · 6-2 · 7). 연결 화면 · 대화 도구 · 시험은 이 표만 읽는다.
 *   원칙   손님이 업체에 **자기 이름으로** 가입해 받은 열쇠를 넣는다(보내는 번호 · 채널 · 요금은 손님 것). 우리 계정으로 대신 보내지 않는다(전기통신사업법 제22조② — 6-1).
 *   칸     넣을 칸은 이름 · 라벨 · 모양(정규식 원문)만. 값은 연결 표(connections · kind api_key)의 봉인 칸에만 있고 화면 · 기록 · AI 에게 가지 않는다
 *   확인   열쇠가 맞는지는 돈이 들지 않는 조회 하나로 본다(check — 업체 공식 문서에서 확인한 끝점만)
 *   상태   ready(지금 연결할 수 있다) · soon(까닭 한 줄). 하는 일(jobs)마다도 ready / soon
 *   요금   단가는 출처 주소 · 확인한 날과 함께. 화면 · 카드에는 늘 '어림'으로만 보인다
 *   숨김   hidden — 연결 화면 목록에 보이지 않는다(코드 · 표는 그대로). 이미 연결한 계정에는 보인다(끊을 수 있게). 까닭 한 줄 필수
 * 규칙 시험: scripts/integrations-connect.test.ts
 */
export type IntegrationJob = "sms" | "alimtalk" | "esign";
export type IntegrationStatus = "ready" | "soon";
export type IntegrationField = {
  name: string;
  label: string;
  /** 모양 — 정규식 원문(화면 · 서버가 같은 글로 검사한다) */
  pattern: string;
  /** 비밀 칸(화면에서 가린 입력) — 비밀이 아니어도 값은 어디에도 돌려주지 않는다 */
  secret: boolean;
  placeholder: string;
};
export type IntegrationPrep = { what: string; where: string; days: string };
export type IntegrationEntry = {
  id: "solapi" | "modusign" | "aligo";
  name: string;
  /** 연결 화면 묶음 */
  group: "message" | "esign";
  /** 무엇을 할 수 있나 한 줄(시트 첫 줄) */
  summary: string;
  jobs: ReadonlyArray<{ job: IntegrationJob; status: IntegrationStatus; why?: string }>;
  fields: readonly IntegrationField[];
  /** 열쇠 확인 — 돈이 들지 않는 조회(업체 문서에서 확인한 끝점) */
  check: { what: string; method: "GET"; path: string; docs: string };
  /** 연결 전에 모을 것 */
  prepare: readonly IntegrationPrep[];
  signupUrl: string;
  priceUrl: string;
  docsUrl: string;
  /** 어림 단가(원, 건당) — 출처 · 확인한 날 · 부가세 */
  prices?: { sms: number; lms: number; alimtalk: number; vat: "별도" | "포함"; checked: string; source: string };
  status: IntegrationStatus;
  why?: string;
  /** 연결 화면에서 숨김(이미 연결한 계정에는 보임) — 까닭 한 줄 */
  hidden?: { why: string };
};

export const INTEGRATION_GROUPS: ReadonlyArray<{ id: IntegrationEntry["group"]; label: string }> = [
  { id: "message", label: "문자 · 알림톡" },
  { id: "esign", label: "전자서명" },
];

export const INTEGRATIONS: readonly IntegrationEntry[] = [
  {
    id: "solapi", name: "솔라피", group: "message",
    summary: "내 발신번호로 문자를 보내고, 카카오 채널이 있으면 알림톡도 보내요.",
    jobs: [{ job: "sms", status: "ready" }, { job: "alimtalk", status: "ready" }],
    fields: [
      { name: "apiKey", label: "API Key", pattern: "^[A-Za-z0-9]{10,64}$", secret: true, placeholder: "솔라피 콘솔 › API Key" },
      { name: "apiSecret", label: "API Secret", pattern: "^[A-Za-z0-9]{16,128}$", secret: true, placeholder: "API Key 옆의 Secret" },
    ],
    check: { what: "잔액 조회(돈 안 듦)", method: "GET", path: "https://api.solapi.com/cash/v1/balance", docs: "https://solapi.com/developers/api/getBalance" },
    prepare: [
      { what: "보낼 번호(발신번호) 등록 — 대표 본인 휴대폰이면 ARS와 본인인증", where: "솔라피 콘솔 › 발신번호", days: "당일" },
      { what: "알림톡을 쓰려면 카카오 비즈니스 채널(사업자등록증)", where: "카카오비즈니스", days: "영업일 3~5일" },
      { what: "알림톡 템플릿 검수", where: "솔라피 콘솔 › 알림톡 템플릿", days: "영업일 2~5일" },
    ],
    signupUrl: "https://console.solapi.com/login",
    priceUrl: "https://solapi.com/pricing",
    docsUrl: "https://solapi.com/developers/api/start",
    prices: { sms: 18, lms: 45, alimtalk: 13, vat: "별도", checked: "2026-12-08", source: "솔라피 공개 요금(설계 글 7장)" },
    status: "ready",
  },
  {
    id: "modusign", name: "모두싸인", group: "esign",
    summary: "모음함의 PDF를 카카오톡이나 메일로 보내 서명을 받아요.",
    jobs: [{ job: "esign", status: "ready" }],
    fields: [
      { name: "email", label: "가입한 메일", pattern: "^[^\\s@]{1,64}@[^\\s@]{1,190}\\.[A-Za-z]{2,24}$", secret: false, placeholder: "모두싸인 로그인 메일" },
      { name: "apiKey", label: "API Key", pattern: "^[A-Za-z0-9+/=_-]{16,200}$", secret: true, placeholder: "모두싸인 › 설정 › API" },
    ],
    check: { what: "내 정보 조회(돈 안 듦)", method: "GET", path: "https://api.modusign.co.kr/user", docs: "https://developers.modusign.co.kr/reference/usercontroller_getuser" },
    prepare: [
      { what: "API를 쓸 수 있는 요금제와 API 이용 승인 워크스페이스", where: "모두싸인 고객센터", days: "확인 못 함" },
      { what: "API Key 발급", where: "모두싸인 › 설정 › API", days: "당일" },
    ],
    signupUrl: "https://modusign.co.kr",
    priceUrl: "https://modusign.co.kr/pricing",
    docsUrl: "https://developers.modusign.co.kr/docs/api-key로-요청하기",
    status: "ready",
    // 2026-12-09 사장님 "싸인은 API 쓰지 말자" — API 는 월 119,000원 요금제 전용이라 손님에게 권하지 않는다. 서명은 자체 서명 링크(lib/sign-link)로
    hidden: { why: "모두싸인 API 는 유료 요금제(월 119,000원) 전용 — 서명은 오늘창업 서명 링크로 받는다(2026-12-09 사장님 결정)" },
  },
  {
    id: "aligo", name: "알리고", group: "message",
    summary: "문자 보내기(다음 차례).",
    jobs: [{ job: "sms", status: "soon", why: "접속 IP 등록이 필요해요." }],
    fields: [],
    check: { what: "잔여 건수 조회", method: "GET", path: "https://apis.aligo.in/remain/", docs: "https://smartsms.aligo.in/admin/api/spec.html" },
    prepare: [{ what: "발신번호 등록", where: "알리고 관리자", days: "확인 못 함" }],
    signupUrl: "https://smartsms.aligo.in",
    priceUrl: "https://smartsms.aligo.in",
    docsUrl: "https://smartsms.aligo.in/admin/api/spec.html",
    status: "soon",
    why: "알리고는 접속 IP를 미리 등록해야 해서, 우리 고정 IP 중계 서버가 생긴 뒤에 열어요.",
  },
];

export const findIntegration = (id: unknown): IntegrationEntry | undefined => (typeof id === "string" ? INTEGRATIONS.find((entry) => entry.id === id) : undefined);
/** 이 일을 지금 할 수 있는 업체(ready 줄 · ready 일) — 표 순서대로 */
export const providersFor = (job: IntegrationJob): IntegrationEntry[] => INTEGRATIONS.filter((entry) => entry.status === "ready" && entry.jobs.some((item) => item.job === job && item.status === "ready"));

/** 칸 검사 — 표의 칸만 · 모양이 맞아야. 값은 앞뒤 빈칸만 지운다. 틀린 칸은 라벨로만 알린다(값은 싣지 않는다) */
export function checkFields(entry: IntegrationEntry, raw: unknown): { ok: true; fields: Record<string, string> } | { ok: false; why: string } {
  const input = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const fields: Record<string, string> = {};
  for (const field of entry.fields) {
    const value = typeof input[field.name] === "string" ? (input[field.name] as string).trim() : "";
    if (!value || !new RegExp(field.pattern).test(value)) return { ok: false, why: `${field.label} 모양이 맞지 않아요.` };
    fields[field.name] = value;
  }
  return { ok: true, fields };
}
