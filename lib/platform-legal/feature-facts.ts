import type { LegalSection } from "./domain";

/*
 * ── 대화 비서 기능별 처리 사실 — 한 표(2026-12-04 초안, 시행 전 전문가 검토 필요) ─────────────────────────────
 * 처리방침 1절(항목) · 2절(보유 기간) · 8절(기능별 처리) · 10절(탈퇴)이 모두 이 표에서 나온다. 기능마다 문장을 따로 쓰지 않는다.
 * 줄마다 근거(어느 가지 · 파일)를 주석으로 단다. 코드에서 못 찾은 칸은 '[확인 필요: …]' 주석을 달고, 공개 문서에는 지어낸 값 대신
 * '정식 출시 전 입력 예정'(pending)을 쓴다. '[확인 필요' · '[검토 필요' 표시는 주석에만 — 공개 문서에 새면 규칙 시험이 떨어진다.
 * 규칙 시험 scripts/legal-agent-facts.test.ts 가 main 에 있는 기능의 숫자(대화 기록 보관 일수 등)를 코드 상수와 맞대 본다.
 * since 가 '#000' 인 줄은 아직 병합 전인 PR 의 코드다 — 그 PR 이 병합되면 시험에 상수 대조를 더한다.
 * 모든 기능은 지금 운영자 계정 + 스위치(기본 꺼짐) 뒤에 있다. 손님에게 여는 것은 이 초안의 전문가 검토 뒤.
 */
export type FeatureFact = {
  id: string;
  /** 처리방침 · 약관에 쓰는 기능 이름 */
  name: string;
  /** 어느 코드에 있나 — 'main' 이면 지금 운영 코드(스위치 꺼짐), '#000' 이면 아직 병합 전인 PR */
  since: string;
  /** 처리하는 항목 */
  items: string;
  /** 이용 목적 */
  purpose: string;
  /** 저장 위치 */
  where: string;
  /** 보유 기간(2절) */
  keep: string;
  /** 보내는 곳(인공지능 사업자 · 수탁자 · 제3자) — 보내지 않으면 null */
  sendsTo: string | null;
  /** 이용자가 지우는 방법 */
  erase: string;
  /** 회원 탈퇴 때 — 서버에서 지우면 true, 남기는 것이 아예 없으면 "none", 그 밖에는 탈퇴 뒤에도 남는 것과 까닭 */
  onAccountDelete: true | "none" | string;
};

/** 서버 대화 기록 보관 일수 — lib/talk/history.ts TALK_HISTORY_LIMITS.keepDays 와 같아야 한다(규칙 시험). 화면 쪽 번들에 대화 코드를 끌어오지 않으려고 숫자만 둔다 */
export const TALK_HISTORY_KEEP_DAYS = 180;

export function featureFacts(pending: string): FeatureFact[] {
  return [
    {
      // main: lib/talk/history.ts · history-supabase.ts · supabase/migrations/20261205130000_talk_history.sql — 스위치 TALK_HISTORY_ENABLED(기본 꺼짐)
      // [확인 필요: 180일 정리는 정해진 시각이 아니라 새 말을 적을 때 2% 확률로 표 전체에서 돈다(history.ts pruneChance) — 정해진 시각 정리를 만들면 '정리할 때' 문구를 뺀다]
      // [확인 필요: 사업 대화 전체를 한 번에 지우는 길이 없다 — 되돌리기 · 새 대화(사업 전 대화)만]
      id: "talk-history",
      name: "서버 대화 기록",
      since: "main",
      items: "대화창에 쓴 말과 답, 대화 안의 카드(승인 요청 · 선택지 · 전화 결과 등), 말한 시각. 저장하기 전에 주민등록번호 · 카드번호 · 비밀번호 모양의 글은 가립니다",
      purpose: "다른 기기에서 대화 이어 보기",
      where: "데이터베이스(이용자 기기에도 최근 200개까지 저장)",
      keep: `마지막 말로부터 ${TALK_HISTORY_KEEP_DAYS}일이 지난 대화는 정리할 때 지웁니다. 대화 하나에 200개가 넘으면 오래된 말부터 지웁니다`,
      sendsTo: "대화할 때 지난 대화 일부를 인공지능 사업자에게 함께 보냅니다",
      erase: "대화를 되돌리면 고른 말 뒤를 지우고, 사업을 만들기 전 대화는 새 대화를 시작하면 지웁니다. 사업 대화 전체는 회원 탈퇴로 지울 수 있습니다",
      onAccountDelete: true, // lib/account-delete.ts removeTalkHistoryRows
    },
    {
      // main #593(병합됨): 표 talk_memories(title 60자 · content 1000자 · quotes) — lib/talk/memory.ts · memory-archive.ts · app/api/talk/route.ts — 스위치 TALK_MEMORY_ENABLED
      // [확인 필요: 보관 기간 · 자동 삭제 없음(계정당 300개 상한만). 기억 화면에 고치기 · 지우기 단추 없음 — 대화 도구 delete_episode 와 API 만]
      // [검토 필요: 기억을 기간 없이 두는 것이 최소 보관 원칙에 맞는지, 기간(예: 마지막 사용 뒤 1년)을 정할지]
      id: "memory",
      name: "기억",
      since: "main",
      items: "대화에서 정리한 기억의 제목과 내용, 그 근거가 된 이용자 말 일부",
      purpose: "다음 대화에서 같은 것을 다시 묻지 않고 이어서 돕기",
      where: "데이터베이스",
      keep: "이용자가 지우거나 회원 탈퇴할 때까지",
      sendsTo: "대화할 때 최근 기억을 인공지능 사업자에게 함께 보내고, 지난 대화를 기억으로 정리할 때 그 대화(가린 뒤)를 인공지능 사업자가 요약합니다",
      erase: "대화에서 그 기억을 지워 달라고 말하기, 대화를 되돌리면 그 뒤에 생긴 기억도 지웁니다",
      onAccountDelete: true, // lib/account-delete.ts removeTalkMemoryRows
    },
    {
      // #596 feat/schedules-suggestions: 표 playbooks · schedules · playbook_runs · talk_activity · talk_notice_settings — lib/schedule/* — 스위치 TALK_SCHEDULE_ENABLED
      // 예약 차례는 기본 도구만 쓰고, 서버 브라우저 일은 min(계정, 절차) 자율 단계로 시작 — 되돌리기 어려운 걸음은 승인 카드로 멈춘다(lib/schedule/turn.ts 머리 주석)
      // [확인 필요: 실행 기록 · 활동 기록 '1년 보관'은 마이그레이션 주석뿐, 지우는 코드 없음. 예약을 지워도 실행 기록은 남는다(set null)]
      id: "schedule",
      name: "예약 작업",
      since: "#596",
      items: "예약한 일의 내용(이용자가 한 말), 반복 시각, 실행할 때마다의 진행 기록 · 쓴 비용, 결과 알림의 제목과 한 줄",
      purpose: "정한 시각에 맡긴 일을 대신 하고 결과 알리기",
      where: "데이터베이스",
      keep: `예약은 이용자가 지울 때까지, 실행 기록과 알림 기록은 ${pending}`,
      sendsTo: "정한 시각마다 예약한 일의 내용을 인공지능 사업자에게 보내 진행합니다(인공지능 국외 이전에 동의하지 않았으면 진행하지 않습니다). 결과는 이메일 발송 업체와 알림으로 알립니다",
      // [확인 필요: 예약 목록 화면은 미뤄졌다(coverage) — 지우기는 /api/talk/actions delete_scheduled_action. 손님이 누르는 자리가 어디인지 #596 병합 전 확인]
      erase: "예약 지우기(지운 예약의 실행 기록은 남습니다)",
      onAccountDelete: true, // #596 lib/account-delete.ts → lib/schedule/delete.ts 7개 표
    },
    {
      // #596: 표 talk_offers(label · quote · state · liked) — lib/suggest/offers.ts(SUGGEST_AI_TRIES_PER_DAY=2) — 스위치 TALK_SUGGEST_ENABLED
      // [확인 필요: 제안의 보관 기간 · 지우는 길 없음(거절은 상태만 바꾼다)]
      id: "suggest",
      name: "먼저 하는 제안",
      since: "#596",
      items: "제안 글과 근거가 된 이용자 말 인용, 받아들임 · 거절 · 좋아요 상태",
      purpose: "이용자가 묻기 전에 할 만한 일을 제안",
      where: "데이터베이스",
      keep: pending,
      sendsTo: "하루 몇 번까지 사업 정보와 최근 대화 일부(가린 뒤)를 인공지능 사업자에게 보내 제안을 만듭니다",
      erase: "제안을 거절할 수 있고, 제안 기록은 회원 탈퇴로 지웁니다",
      onAccountDelete: true, // #596 lib/schedule/delete.ts 에 talk_offers 포함
    },
    {
      // main: supabase/migrations/20261204120000_agent_work_tables.sql work_notice_* · lib/agent/remote/notices.ts(받는 주소는 보내는 순간 계정에서 읽고 저장하지 않는다) · Resend
      // [확인 필요: 알림 기록(slots · sends)의 보관 기간 · 자동 삭제 없음 — 미뤄 둔 알림(deferred)만 보낼 때 지운다]
      id: "work-notice",
      name: "작업 알림 메일",
      since: "main",
      items: "알림 설정(받기 · 진행 중 알림 · 내용 숨기기), 보낸 알림 기록(작업 서버 가명으로 구분), 보내기를 미룬 알림",
      purpose: "앱을 닫아도 대신 하는 일의 '직접 하실 일 · 끝 · 실패'를 알리기",
      where: "데이터베이스(받는 이메일 주소는 보낼 때 계정에서 읽고 따로 저장하지 않습니다)",
      keep: `설정은 바꾸거나 회원 탈퇴할 때까지, 보낸 알림 기록은 ${pending}`,
      sendsTo: "이메일 발송 업체(Resend)",
      erase: "내 설정 › 알림에서 끄기",
      onAccountDelete: true, // lib/agent/work-rows-delete.ts
    },
    {
      // #596: 표 push_devices(endpoint · webpush_keys) — lib/push/web-push.ts(받는 곳: fcm.googleapis.com · Mozilla · web.push.apple.com · notify.windows.com, TTL 12시간) — 스위치 WEB_PUSH_ENABLED
      // 기기: localStorage oneul.push.device.v1 · 쿠키 oneul_push_device(1년)
      // [확인 필요: 시간 만료 없음 — 404/410 이면 disabled_at 만 적고 지우지 않는다]
      // [확인 필요: #602 도 같은 이름의 표 push_devices 를 다른 칸으로 만든다 — 두 PR 을 합칠 때 표 하나로 정한 뒤 이 줄과 앱 알림 줄을 맞춘다]
      id: "web-push",
      name: "웹 알림",
      since: "#596",
      items: "브라우저가 만든 알림 받을 주소와 암호화 열쇠, 이 기기를 알아보는 표시(브라우저 저장소 · 쿠키 1년)",
      purpose: "대신 하는 일과 예약 작업의 소식을 브라우저 알림으로 보내기",
      where: "데이터베이스와 이용자 기기",
      keep: "알림을 끄거나 로그아웃하거나 회원 탈퇴할 때까지",
      sendsTo: "브라우저 회사의 알림 서버(Google · Mozilla · Apple · Microsoft)에 암호화한 알림(제목 · 짧은 본문)을 보내며, 알림 서버는 전달될 때까지 최대 12시간 보관합니다",
      erase: "알림 끄기, 로그아웃하면 그 기기의 알림 주소를 지웁니다",
      onAccountDelete: true, // #596 lib/account-delete.ts + 계정 삭제 cascade
    },
    {
      // #602 feat/app-push-vault-widget: 표 push_devices(device_id · token · platform · app_build · task_progress · content_hidden · account_tag · last_seen_at) · push_progress_displays(content) — 스위치 PUSH_ENABLED
      // 받는 곳: APNs api.push.apple.com, FCM fcm.googleapis.com(TTL 알림 24시간 · 진행 8시간) — payload.ts · progress.ts
      // [확인 필요: 시간 만료 없음 — 죽은 토큰은 disabled_at 만. 앱이 contentHidden:false 를 고정으로 보내 '내용 숨기기'가 앱 알림에 아직 안 걸린다]
      id: "app-push",
      name: "앱 알림",
      since: "#602",
      items: "앱이 만든 기기 번호, 알림 토큰, 기기 종류 · 앱 버전, 진행 알림 설정, 마지막 접속 시각, 마지막으로 보낸 진행 표시 내용",
      purpose: "앱 알림과 대신 하는 일의 진행 표시(잠금 화면 포함) 보내기",
      where: "데이터베이스와 이용자 기기",
      keep: "로그아웃하거나 회원 탈퇴할 때까지",
      sendsTo: "Apple(APNs) · Google(FCM)에 알림 제목 · 본문 · 앱 안 주소와 진행 표시(작업 제목 · 사이트 이름 · 진행 정도)를 보냅니다",
      erase: "휴대폰 설정에서 알림 끄기, 로그아웃하면 그 기기의 알림 토큰을 지웁니다",
      onAccountDelete: true, // #602 lib/account-delete.ts removeAppDeviceRows
    },
    {
      // #587 feat/connect-mcp: 표 connections(server_url · scopes · oauth 공개값) · connection_secrets(AES-256-GCM 봉투) · connection_events(시각 · 행동 · 도구 이름 · 결과 — 입력 · 결과 내용 없음) — 스위치 MCP_CONNECT_ENABLED, 열쇠 CONNECT_VAULT_KEY
      // tools/call 코드가 없다 — 도구 실행 결과가 AI 로 가는 길이 아직 없다(mcp-client.ts · service.ts)
      // [확인 필요: grant_days(기본 30) · access_expires_at 로 만료시키는 코드 없음, 토큰 갱신 호출 없음. 사용 기록(events)은 끊은 뒤에도 남고 보관 기간 없음]
      id: "connected-apps",
      name: "연결된 앱",
      since: "#587",
      items: "연결한 서비스 이름 · 주소 · 허락한 권한, 그 서비스가 준 접근 토큰(암호화 보관), 연결과 사용 기록(시각 · 동작 · 기능 이름 · 성공 여부 — 주고받은 내용은 남기지 않음)",
      purpose: "이용자가 연결한 서비스의 기능을 맡긴 일에 쓰기",
      where: "데이터베이스(토큰은 암호문)",
      keep: `연결은 끊거나 회원 탈퇴할 때까지, 사용 기록은 ${pending}`,
      sendsTo: "이용자가 연결한 서비스에 오늘창업의 등록 정보와 이용자가 허락한 권한으로 요청을 보냅니다. 연결한 서비스에서 가져온 내용을 인공지능 사업자에게 보내는 기능은 아직 없으며, 만들 때 이 방침을 먼저 고칩니다",
      erase: "연결된 앱에서 연결 끊기(그 서비스에 권한 철회를 요청한 뒤 토큰을 지웁니다)",
      onAccountDelete: true, // #587 lib/account-delete.ts removeOwnerConnections
    },
    {
      // #602: 표 agent_vault_account_keys(sign_pk · log_pk) · agent_vault_delegation(days · off_at · not_after) — 비밀값 칸 없음. 기기: iOS 키체인(kSecAttrSynchronizable — iCloud 키체인 동기화) · Android Keystore(Block Store 백업은 종단간 암호화일 때만)
      // 작업 서버는 빌린 열쇠를 메모리에만(runner-keys.ts), DEFAULT_GRANT_DAYS=30 · 1~30일(rules.ts) — 스위치 PHONE_VAULT_ENABLED
      // [확인 필요: 허락 끄기 화면 없음(API op:"revoke" 만), 탈퇴 · 로그아웃 때 기기 열쇠를 지우는 코드 없음]
      id: "phone-vault",
      name: "휴대폰 금고",
      since: "#602",
      items: "앱에서 켠 경우 이용자 휴대폰에서 만든 금고 열쇠(휴대폰 안에만 둠), 서버에는 그 열쇠의 공개 부분과 허락한 기간",
      purpose: "맡긴 로그인 상태를 이용자 휴대폰의 열쇠로 잠그고, 이용자가 허락한 기간에만 대행에 쓰기",
      where: "이용자 휴대폰의 보안 저장소(아이폰은 iCloud 키체인 동기화 포함), 데이터베이스(공개 부분 · 허락 기간), 작업 서버 메모리(허락 기간 동안 빌린 열쇠)",
      keep: "허락 기간(1~30일)이 끝나면 작업 서버가 빌린 열쇠를 지웁니다. 서버의 공개 부분은 회원 탈퇴할 때까지",
      sendsTo: null,
      // 아이폰 키체인 항목은 앱을 지워도 남을 수 있다(kSecAttrSynchronizable — iCloud 키체인) — 지운다고 쓰지 않는다
      erase: "회원 탈퇴하면 서버의 기록을 지웁니다. 휴대폰 안의 열쇠를 지우는 기능은 준비 중이며, 아이폰에서는 앱을 지워도 키체인에 남을 수 있습니다",
      onAccountDelete: true, // #602 lib/app/rows-delete.ts 두 표
    },
    {
      // 진행 중 작업 폴더 feat/device-browser(커밋 전): 기기 → 작업 서버 wss(device=1) — protocol.ts(페이지 글 8000자 · 요소 400개 · 그림 base64) · page-agent.ts(비밀 칸 값 지움) — 스위치 DEVICE_BROWSER_ENABLED
      // 서버에 그림 · 요약을 저장하지 않는다(protocol.ts), 금고를 쓰지 않는다(core.ts). iOS websiteDataStore .default() — 쿠키 · 로그인이 휴대폰에 남는다
      // [확인 필요: 화면 그림(JPEG)이 지금 코드에서 AI 에 붙지 않는 것으로 읽힘(claude-brain 은 PNG 만) — 방침은 넓게 '보낼 수 있다'로 적었다. 앱 안 브라우저 쿠키를 지우는 화면 없음]
      id: "device-browser",
      name: "휴대폰 안 브라우저",
      since: "feat/device-browser",
      items: "앱의 휴대폰 안 브라우저에서 연 페이지의 주소 · 제목 · 글과 화면 요소(비밀번호 칸 값은 휴대폰과 서버에서 지움), 화면 그림",
      purpose: "이용자 휴대폰 안에서 맡긴 일을 진행",
      where: "작업 서버를 거쳐 처리하고 저장하지 않습니다. 그 브라우저의 쿠키와 로그인은 이용자 휴대폰에 남습니다",
      keep: "작업 서버에는 남기지 않습니다. 휴대폰의 쿠키 · 로그인은 이용자가 지울 때까지",
      sendsTo: "페이지 글과 화면 요소, 필요할 때 화면 그림을 인공지능 사업자에게 보냅니다",
      erase: "휴대폰에 남은 쿠키 · 로그인은 앱을 지우면 함께 지워집니다",
      onAccountDelete: "휴대폰에만 있는 쿠키 · 로그인은 탈퇴로 지워지지 않습니다",
    },
    {
      // main e537f76b(#589): scripts/agent-runner/remote/rtc.ts(iceServers: [] — TURN · STUN 없음, 기록 · 파일 없음) · lib/agent/remote/input.ts(입력은 브라우저에 넣고 버린다) — 스위치 AGENT_LIVE_WEBRTC
      id: "live-handover",
      name: "넘겨받기 실시간 화면",
      since: "main",
      items: "서버 브라우저 화면 영상, 넘겨받은 동안 이용자가 한 입력(글자 · 누르기 · 붙여넣기)",
      purpose: "이용자가 직접 해야 하는 단계를 이용자 기기에서 진행",
      where: "저장하지 않습니다. 영상은 작업 서버(대한민국 서울)에서 이용자 기기로 바로 보내며 중계 업체를 거치지 않습니다",
      keep: "녹화하거나 파일로 남기지 않고, 입력 내용도 기록하지 않습니다",
      sendsTo: null,
      erase: "남기는 것이 없습니다",
      onAccountDelete: "none",
    },
    {
      // #595 feat/artifacts-miniapp: 표 talk_artifacts(title · state=미니앱 저장 칸 200개 · 10만 자) · talk_artifact_versions(문서 · HTML · 그림) — lib/artifacts/*(판 30개 · 계정당 300개) — 스위치 TALK_ARTIFACTS_ENABLED
      // 미니앱: srcdoc iframe · sandbox "allow-scripts allow-forms"(same-origin 없음) · CSP connect-src 'none'. 공개 링크 · 공유 없음. 이미지 업체 없음(가짜 SVG, 운영은 '준비 중' — ARTIFACT_IMAGE_API_KEY 이름만)
      // [확인 필요: 보관함 화면에 지우기 단추 · 대화 도구 없음(API DELETE /api/artifacts/[id] 만)]
      id: "artifacts",
      name: "보관함",
      since: "#595",
      items: "만든 결과물의 제목과 내용(문서 글, 그림과 그 설명, 미니앱 화면 코드), 고친 판, 미니앱 안에서 이용자가 입력해 저장한 값",
      purpose: "대화로 만든 결과물을 보관하고 다시 열기",
      where: "데이터베이스",
      keep: "이용자가 지우거나 회원 탈퇴할 때까지(고친 판은 최근 것 몇 개만 남기고 오래된 판부터 지웁니다)",
      sendsTo: "만들 때 부탁한 글과 사업 정보 일부(가린 뒤)를 인공지능 사업자에게 보냅니다. 그림 만들기 업체는 아직 연결하지 않았습니다",
      erase: "보관함에서 지우기는 준비 중이며, 회원 탈퇴로 모두 지울 수 있습니다",
      onAccountDelete: true, // #595 lib/account-delete.ts
    },
    {
      // #597 feat/person-profile: lib/people/store.ts — 기기 localStorage 'oneulstart:people:v1' 만(서버에 올리지 않음). 칸 id · name(40자) · 직원/거래처 · level(공개 범위 1~4, 기본 1)
      // [확인 필요: #596 이 서버 표 people(이름 · 역할 · 동의)을 만들지만 쓰는 코드는 탈퇴 삭제뿐 — 쓰게 되면 이 줄의 저장 위치를 고친다]
      id: "people",
      name: "사람과 공개 범위",
      since: "#597",
      items: "이용자가 적어 둔 사람의 이름, 관계(직원 · 거래처), 공개 범위 단계",
      purpose: "이용자가 함께 일하는 사람을 정리하고, 앞으로 그 사람과 이야기할 때 어디까지 말할지 정하기",
      where: "이용자 기기에만 저장합니다(서버에 올리지 않음)",
      keep: "이용자가 지울 때까지",
      sendsTo: null,
      erase: "사람 프로필 › 연락처 삭제",
      onAccountDelete: "기기에만 있어 탈퇴로 지워지지 않으며, 브라우저 · 앱의 저장소를 지우면 사라집니다",
    },
    {
      // main #598: lib/voice/dictation.ts(브라우저 음성 인식 ko-KR, 소리를 저장 · 전송하지 않음) · storage.ts channel:"voice" — 업체 받아쓰기는 언제나 꺼짐(VOICE_VENDOR_LIST 모두 wired: false)
      // [확인 필요: 브라우저 · 운영체제가 소리를 그 회사 서버로 보내는지는 코드 밖(브라우저마다 다름)]
      id: "dictation",
      name: "받아쓰기",
      since: "main",
      items: "말로 입력한 글과 '말로 입력함' 표시",
      purpose: "말로 대화 입력하기",
      where: "받아쓴 글은 입력창에 들어가며, 이용자가 보내면 대화와 같이 다룹니다. 오늘창업은 소리를 받거나 저장하지 않습니다",
      keep: "대화와 같음",
      sendsTo: "소리를 글로 바꾸는 일은 이용자 기기의 브라우저 · 운영체제 음성 인식 기능이 하며, 그 처리는 브라우저 · 운영체제 회사의 방침을 따릅니다",
      erase: "대화와 같음",
      onAccountDelete: "none", // 받아쓴 글은 대화 기록으로만 남는다 — 대화 기록 줄을 따른다
    },
    {
      // main #598: lib/phone/*(PHONE_VENDOR_LIST 모두 wired: false · livePhoneVendor → null), service.ts(녹음 주소 · 소리는 버림), number.ts(대화에서 말한 번호만, 긴급 · 060 · 해외 막음), call-card.ts, call-usage.ts(rate_limits) — 스위치 TALK_PHONE_ENABLED
      // [확인 필요: 통화 분 · 횟수를 세는 rate_limits 줄을 지우는 함수(0018)를 부르는 코드 없음 — 탈퇴 때도 남는다]
      id: "phone",
      name: "전화 대행",
      since: "main",
      items: "상대 전화번호(이용자가 대화에서 알려 준 번호), 통화 목적 · 상대 이름 · 물어볼 질문 · 상호, 통화 결과(받아쓴 글과 정리), 통화 시간과 횟수",
      purpose: "이용자 대신 가게 · 기관에 전화해 묻고 결과 알리기",
      where: "통화 결과는 대화 기록과 같은 곳(기기, 서버 대화 기록을 쓰면 서버)에, 통화 시간 · 횟수는 이용 한도 기록에",
      keep: `통화 결과는 대화 기록과 같고, 이용 한도 기록은 ${pending}`,
      sendsTo: "전화 업체(수탁자)에 번호와 통화 내용(목적 · 질문 · 상호)을 보내고 받아쓴 글과 정리를 받습니다. 녹음과 소리는 받지 않습니다. 통화 상대는 질문을 듣습니다",
      erase: "대화와 같음",
      onAccountDelete: "통화 시간 · 횟수를 센 이용 한도 기록(가명)이 남습니다. 통화 결과는 대화 기록과 같이 지웁니다",
    },
    {
      // main #572: lib/consent/ai-consent-service.ts(계정 app_metadata.ai_transfer_consent {version, agreedAt, runs 8개}) · 쿠키 oneul_ai_consent(1년, httpOnly, 서명) — 새 표 없음
      id: "ai-consent",
      name: "인공지능 국외 이전 동의 기록",
      since: "main",
      items: "동의한 안내의 버전과 동의 시각, 동의한 뒤 시작한 대행 작업 번호(최근 8개)",
      purpose: "동의 확인과, 철회할 때 진행 중인 대행 멈추기",
      where: "로그인 계정 정보와 이용자 기기의 서명된 쿠키(1년)",
      keep: "철회하거나 회원 탈퇴할 때까지(기기 쿠키는 1년)",
      sendsTo: null,
      erase: "내 설정 › AI 국외 이전 동의에서 철회",
      onAccountDelete: "기기의 동의 쿠키가 남아 1년 뒤 만료됩니다. 계정의 동의 기록은 계정과 함께 지웁니다",
    },
  ];
}

/** 8절 끝에 붙는 줄 — 표 한 줄로 담기지 않는 사실 */
export const FEATURE_NOTES: readonly string[] = [
  // #602 WorkActivityWidget.swift(headline · detail · badge · 진행 막대) · 홈 위젯 snapshot.json(고정 문구)
  "위젯: 홈 화면 위젯에는 서비스 이름과 대화 단추만 있고 개인정보를 담지 않습니다. 잠금 화면의 진행 표시에는 작업 제목과 사이트 이름이 보일 수 있습니다.",
  // #595 miniapp.ts · components/miniapp-frame.tsx
  "미니앱: 이용자 기기에서 바깥과 통신하지 못하게 막은 격리된 틀 안에서 실행하며, 다른 사람에게 공개하는 링크는 없습니다.",
  // #597 lib/people/store.ts '직원 연결이 생기면 읽는다' — 지금 읽는 곳 없음
  "공개 범위: 앞으로 이용자 대신 다른 사람과 이야기하는 기능에서, 인공지능이 이용자에 대해 말할 수 있는 상한입니다(처음 만난 사이 · 아는 사이 · 가까운 사이 · 모두 나누는 사이). 그 기능을 열기 전에는 다른 사람에게 보이지 않고 인공지능에도 보내지 않습니다.",
  "연결을 끊거나 정보를 지워도, 이미 대화 · 기억 · 계획서 · 신청서에 들어간 내용은 그곳의 기준에 따라 남습니다.",
];

/** 8절 — 기능별 처리(한 표에서) */
export function featureSection(pending: string, title: string): LegalSection {
  return {
    title,
    paragraphs: ["아래 기능은 단계적으로 제공합니다. 제공을 시작하기 전에는 이용자의 정보를 처리하지 않으며, 시작할 때 서비스 화면에서 알립니다. 기능마다 처리하는 항목, 저장 위치, 보관 기간, 보내는 곳과 지우는 방법은 다음과 같습니다."],
    items: [
      ...featureFacts(pending).map((fact) => `${fact.name}: 항목 — ${fact.items} / 목적 — ${fact.purpose} / 저장 — ${fact.where} / 보관 — ${fact.keep} / 보내는 곳 — ${fact.sendsTo ?? "보내지 않습니다"} / 지우기 — ${fact.erase}`),
      ...FEATURE_NOTES,
    ],
  };
}
