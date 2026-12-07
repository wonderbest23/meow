/*
 * 이 기기(브라우저)에 남기는 저장 칸 표 — 한 곳. 규칙(2026-12-07 사이트 점검 B-43: 같은 휴대폰에서 계정을 바꾸자 앞 계정의 직원 · 당부 · 모의 참여가 그대로 보였다):
 *   기기에 저장하는 손님 자료는 모두
 *     (가) account — 계정이 바뀌면(로그아웃 없이 세션만 바뀌어도) 지운다: 화면이 claimDeviceAccount(지금 계정) 를 먼저 부른다
 *     (나) logout  — 로그아웃 · 세션 만료 · 계정이 바뀐 것을 저장본이 알아챘을 때 지운다(plan-store.ts clearLocalState → clearCustomerDeviceData)
 *   이거나, 손님 자료가 아닌 기기 설정이면 device — 까닭 한 줄을 붙인다(테마 · 글자 칸 폭 같은 것).
 *   열쇠는 정확한 이름이거나, ':' · '.' · '-' 로 끝나면 그 앞머리로 시작하는 모든 열쇠다. localStorage · sessionStorage 둘 다 같은 표로 지운다.
 * 규칙 시험: scripts/device-data-owner.test.ts — 저장소 전체의 저장 열쇠를 모아 이 표에 없는 열쇠가 있으면 실패한다.
 * 이 파일은 브라우저 없이도 읽힌다(시험이 그대로 부른다) — window 는 함수 안에서만 만진다.
 */
export type DeviceDataKind = "account" | "logout" | "device";
export type DeviceDataEntry = { key: string; kind: DeviceDataKind; what: string; idb?: true };

export const DEVICE_DATA: readonly DeviceDataEntry[] = [
  // (가) 계정이 바뀌면 지운다 — 이 기기에만 있고 서버에 없는 손님 자료
  { key: "oneulstart:people:v1", kind: "account", what: "사람 탭의 직원 · 거래처(이름 · 관계 · 당부 · 공개 범위 · 차단) — lib/people/store.ts" },
  { key: "oneul_showcase_v1", kind: "account", what: "사업 구경 응원 · 저장 · 단골 · 모의 참여 · 질문 — lib/explore/showcase-store.ts" },
  { key: "oneulstart.workmap.v1", kind: "account", what: "일 지도(직원 연결 1단계) 결과 — lib/staff-map/device-store.ts" },
  { key: "oneulstart:device-account", kind: "logout", what: "이 기기 자료가 어느 계정 것인지 표(계정 구분값 — 자격 증명 아님)" },
  // (나) 로그아웃 때 지운다
  { key: "oneul-plan-demo-v1", kind: "logout", what: "사업 · 계획서 저장본(계정별 :owner 꼬리 · 격리 사본 포함)" },
  { key: "oneul-plan-demo-v1:", kind: "logout", what: "사업 저장본의 계정별 · 격리 · 숨김 사본" },
  { key: "oneul-plan-cache-owner", kind: "logout", what: "사업 저장본의 주인 표" },
  { key: "oneul-plan-cache-account", kind: "logout", what: "사업 저장본의 계정 표" },
  { key: "plan-builder-deleted-ids", kind: "logout", what: "이 기기에서 지운 사업 번호" },
  { key: "oneul-document-draft:", kind: "logout", what: "계획서 장 고치던 글" },
  { key: "answer-suggestions:", kind: "logout", what: "사업마다 답 추천" },
  { key: "business-intake:v2:", kind: "logout", what: "사업 묻기 대화의 쓰던 답" },
  { key: "coach-input:", kind: "logout", what: "대화 입력칸에 쓰던 글" },
  { key: "oneul-landing-draft", kind: "logout", what: "첫 화면에 쓰던 사업 글" },
  { key: "oneul-landing-idea", kind: "logout", what: "첫 화면에서 넘긴 사업 글(5분)" },
  { key: "oneul-reply-hint:", kind: "logout", what: "사업마다 답 도움말" },
  { key: "oneul:homepage-editor:", kind: "logout", what: "홈페이지 편집기 되살리기 사본" },
  { key: "oneul:last-intake", kind: "logout", what: "마지막으로 연 사업 묻기" },
  { key: "oneul:paid-autostart:", kind: "logout", what: "결제 뒤 자동 시작 표시(사업마다)" },
  { key: "oneul:studio-text:", kind: "logout", what: "사업마다 쓰던 스튜디오 글" },
  { key: "oneul:talk-epoch:v1", kind: "logout", what: "대화 맞추기 판 번호(사업마다)" },
  { key: "oneul:talk-send", kind: "logout", what: "대화로 넘겨 바로 보낼 말" },
  { key: "oneulstart.agent.run.", kind: "logout", what: "대신 해 주기 진행 중인 일(사업마다)" },
  { key: "oneulstart.agent.vault.", kind: "logout", what: "대신 해 주기 금고에 적던 값(사업마다)" },
  { key: "oneulstart.away.after", kind: "logout", what: "다른 화면에 있을 때 온 결과 — 기준 시각" },
  { key: "oneulstart.away.seen", kind: "logout", what: "다른 화면에 있을 때 온 결과 — 본 것" },
  { key: "oneulstart.away.unseen", kind: "logout", what: "다른 화면에 있을 때 온 결과 — 안 본 수" },
  { key: "oneulstart.consult.handoff", kind: "logout", what: "상담으로 넘긴 글" },
  { key: "oneulstart.talk.", kind: "logout", what: "자율 채팅 대화(사업마다) · 마지막 대화 · 연결 초안" },
  { key: "oneulstart:document-complete:", kind: "logout", what: "계획서 완성 알림을 본 표시(사업마다)" },
  { key: "oneulstart:homepage-status", kind: "logout", what: "사업마다 홈페이지 상태" },
  { key: "oneulstart:name-ask:", kind: "logout", what: "홈페이지 이름 묻기를 본 표시(사업마다)" },
  { key: "oneulstart:support-draft:", kind: "logout", what: "고객센터에 쓰던 글" },
  { key: "oneulstart:talk:pay-opened:v1", kind: "logout", what: "대화 결제 카드를 연 기록" },
  { key: "oneul-talk-media", kind: "logout", what: "대화 첨부 사진 썸네일(IndexedDB)", idb: true },
  // 옛 화면(venture-*) — 지금 손님 길에는 없지만 남은 저장본이 있으면 지운다
  { key: "venture-beginner-missions-demo", kind: "logout", what: "옛 화면 할 일" },
  { key: "venture-conversation-draft", kind: "logout", what: "옛 화면 쓰던 글" },
  { key: "venture-current-screen", kind: "logout", what: "옛 화면 자리" },
  { key: "venture-direct-plan-job", kind: "logout", what: "옛 화면 작업" },
  { key: "venture-dna", kind: "logout", what: "옛 화면 성향 답" },
  { key: "venture-document-drafts-demo-v1", kind: "logout", what: "옛 화면 문서 초안" },
  { key: "venture-paid-report-landing-demo", kind: "logout", what: "옛 화면 보고서" },
  { key: "venture-pending-order", kind: "logout", what: "옛 화면 주문" },
  { key: "venture-presentation-drafts-demo-v1", kind: "logout", what: "옛 화면 발표 초안" },
  { key: "venture-project-id", kind: "logout", what: "옛 화면 프로젝트 번호" },
  { key: "venture-sample-return", kind: "logout", what: "옛 화면 예시 자리" },
  { key: "venture-sample-view", kind: "logout", what: "옛 화면 예시 보기" },
  { key: "venture-selected-opportunity", kind: "logout", what: "옛 화면 고른 기회" },
  { key: "venture-workspace-", kind: "logout", what: "옛 화면 작업 공간" },
  // 기기 설정 — 손님 자료가 아니다(까닭)
  { key: "oneul-plan-authed", kind: "device", what: "로그인한 적이 있는지 0/1 — 로그아웃 때 0 으로 적는다(plan-store.ts writeAuthFlag)" },
  { key: "oneul-plan-emphasis", kind: "device", what: "계획서 숫자 강조 켜기/끄기" },
  { key: "oneul-remember", kind: "device", what: "로그인 화면 '이메일 기억' 고름 — 손님이 기억하라고 고른 것" },
  { key: "oneul-remember-email", kind: "device", what: "로그인 화면 '이메일 기억'을 고른 손님의 이메일 — 고른 뜻대로 남긴다(끄면 지움)" },
  { key: "oneul-talk-recent-emoji", kind: "device", what: "최근 쓴 반응 이모지" },
  { key: "oneul-theme", kind: "device", what: "화면 테마(라이트 · 다크 · 시스템)" },
  { key: "oneul-wide-home", kind: "device", what: "첫 화면 넓게 보기(탭 동안)" },
  { key: "oneul:guest-next", kind: "device", what: "로그인 뒤 돌아갈 화면 주소" },
  { key: "oneul:support-badge", kind: "device", what: "고객센터 단추 숫자 보이기" },
  { key: "oneul.push.asked", kind: "device", what: "기기 알림 허락을 물었는지" },
  { key: "oneul.push.asked.v1", kind: "device", what: "웹 알림 허락을 물었는지" },
  { key: "oneul.push.device.v1", kind: "device", what: "이 기기 알림 등록 번호" },
  { key: "oneul.push.synced", kind: "device", what: "기기 알림 등록을 서버에 맞춘 때" },
  { key: "oneul.vault.renewedAt", kind: "device", what: "기기 금고 열쇠를 새로 한 때" },
  { key: "oneulstart.agent.trackpad", kind: "device", what: "원격 화면 터치패드 켜기/끄기" },
  { key: "oneulstart.hidden-before", kind: "device", what: "서버가 알려 준 숨김 기준 시각" },
  { key: "oneulstart:alert-kinds:v1", kind: "device", what: "알림 종류 켜기/끄기" },
  { key: "oneulstart:app-lock:open", kind: "device", what: "앱 잠금을 이 탭에서 풀었는지" },
  { key: "oneulstart:app-lock:v1", kind: "device", what: "앱 잠금 설정(이 기기 잠금)" },
  { key: "oneulstart:chat-width", kind: "device", what: "대화 칸 폭" },
  { key: "oneulstart:frame-gap:v1", kind: "device", what: "화면 아래 틈 기준값(화면 크기마다)" },
  { key: "oneulstart:intake-split:answering", kind: "device", what: "묻기 화면 칸 나눔" },
  { key: "oneulstart:rail-collapsed", kind: "device", what: "왼쪽 메뉴 접기" },
  { key: "oneulstart:rail-plans-open", kind: "device", what: "왼쪽 사업 목록 펼치기" },
  { key: "oneulstart:rail-plans-shown", kind: "device", what: "왼쪽 사업 목록 보이기" },
  { key: "oneulstart:talk-return:v1", kind: "device", what: "대화로 돌아갈 화면 주소(탭 동안)" },
  { key: "venture-landing-visitor", kind: "device", what: "공개 홈페이지 방문 세기용 무작위 번호" },
];

/** 이 표가 말하는 열쇠인가 — 정확히 같거나, ':' · '.' · '-' 로 끝나는 앞머리로 시작 */
export function deviceDataEntry(key: string): DeviceDataEntry | null {
  let found: DeviceDataEntry | null = null;
  for (const entry of DEVICE_DATA) {
    const prefix = /[:.\-]$/.test(entry.key);
    if (entry.key === key || (prefix && key.startsWith(entry.key))) if (!found || entry.key.length > found.key.length) found = entry;
  }
  return found;
}

type KeyedStorage = Pick<Storage, "key" | "removeItem" | "getItem" | "setItem"> & { readonly length: number };
const wipe = (storage: KeyedStorage | null | undefined, kinds: readonly DeviceDataKind[]) => {
  if (!storage) return;
  try {
    for (let index = storage.length - 1; index >= 0; index--) {
      const key = storage.key(index);
      const entry = key ? deviceDataEntry(key) : null;
      if (key && entry && !entry.idb && kinds.includes(entry.kind)) storage.removeItem(key);
    }
  } catch { /* 저장 칸이 막혀 있으면 지울 것도 없다 */ }
};

const browserStores = (): { local: KeyedStorage | null; session: KeyedStorage | null } => {
  const get = (name: "localStorage" | "sessionStorage") => { try { return typeof window === "undefined" ? null : window[name]; } catch { return null; } };
  return { local: get("localStorage"), session: get("sessionStorage") };
};

/** 로그아웃 — (가) · (나) 열쇠를 모두 지운다(기기 설정은 남긴다). IndexedDB 칸은 통째로 지운다 */
export function clearCustomerDeviceData(stores = browserStores(), idb: Pick<IDBFactory, "deleteDatabase"> | null = typeof indexedDB === "undefined" ? null : indexedDB) {
  wipe(stores.local, ["account", "logout"]);
  wipe(stores.session, ["account", "logout"]);
  for (const entry of DEVICE_DATA) if (entry.idb && entry.kind !== "device") { try { idb?.deleteDatabase(entry.key); } catch { /* 없으면 그만 */ } }
}

export const DEVICE_ACCOUNT_KEY = "oneulstart:device-account";
/**
 * 지금 계정으로 이 기기 자료를 쓰기 전에 — 표의 계정과 다르면(다른 계정 · 표 없음 = 누구 것인지 모름) (가) 열쇠를 지우고 표를 지금 계정으로 바꾼다.
 * 지웠으면 true. account 는 서버가 그린 화면이 넘겨 준 계정 구분값(lib/plan-builder/account-linking.ts planOwnerKey — 자격 증명이 아니다).
 */
export function claimDeviceAccount(account: string, stores = browserStores()): boolean {
  const local = stores.local;
  if (!local || !account) return false;
  let current: string | null = null;
  try { current = local.getItem(DEVICE_ACCOUNT_KEY); } catch { return false; }
  if (current === account) return false;
  wipe(local, ["account"]);
  wipe(stores.session, ["account"]);
  try { local.setItem(DEVICE_ACCOUNT_KEY, account); } catch { /* 못 적으면 다음에 또 지운다(안전한 쪽) */ }
  return true;
}
