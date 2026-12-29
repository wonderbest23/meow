import { CONNECTION_KEEP_DAYS } from "../agent/connections";
import { RETENTION_DAYS } from "../retention/rules";

/*
 * 개인정보 보호 안내 한 장 — 내 설정(/plan/my)에 보인다. 저장소의 실제 구현과 맞는 말만 적는다(과장 금지).
 * 줄마다 근거(basis: 파일 + 그 파일에 있어야 하는 글)를 붙여 둔다 — 구현이 바뀌어 근거가 사라지면 규칙 시험(scripts/prefs-autonomy.test.ts)이 떨어지고, 그때 안내도 고친다.
 * 적지 않은 것: '안전하다 · 유출되지 않는다' 같은 약속(구현이 보여 주는 것은 '무엇을 어디에 어떻게 두는가'까지다).
 * 2026-12-20 마지막 다듬기: 기술 말(AES-256-GCM · DB · 암호문 · 작업 서버 · 가명)을 쉬운 말로 — 뜻은 근거 그대로. 법적 처리방침(/privacy)은 따로다.
 * 2026-12-29 화면 점검: 여덟 줄을 여섯 줄로 — 겹치는 것(잠그기 + 열쇠 · 지우는 때 셋)을 합치고 제목을 되풀이하던 설명을 줄였다. 약속과 근거(basis)는 하나도 빼지 않았다.
 *   대화 기록 줄은 운영 설정(서버 대화 기록 TALK_HISTORY_ENABLED=1)과 어긋나 있었다('서버에 저장하지 않아요') — 근거에 운영 설정을 넣었다(scripts/rule-final-ui-pass.test.ts U5).
 */
export type PrivacyFact = { id: string; title: string; line: string; basis: ReadonlyArray<{ file: string; has: RegExp }> };

export const PRIVACY_FACTS: ReadonlyArray<PrivacyFact> = [
  { id: "no-password", title: "비밀번호는 저장하지 않아요", line: "아이디 · 비밀번호 · 인증번호는 직접 넣어요.",
    basis: [{ file: "lib/agent/vault-api.ts", has: /아이디 · 비밀번호\(login\)는 받지 않는다/ }, { file: "lib/agent/vault-api.ts", has: /"kind_not_allowed"/ }] },
  // 잠그기(하나하나 다른 열쇠) + 열쇠는 다른 곳 — 두 줄이던 것을 하나로
  { id: "sealed", title: "연결한 로그인은 암호화해요", line: "하나씩 따로 잠그고, 푸는 열쇠는 다른 곳에 둬요.",
    basis: [{ file: "lib/agent/vault-sealed/crypto.ts", has: /AES-GCM/ }, { file: "supabase/migrations/20261203120000_agent_sealed_items.sql", has: /ciphertext text not null/ },
      { file: "lib/agent/vault-api.ts", has: /이 서버에는 금고 열쇠\(AGENT_VAULT_KEY\)가 없다/ }, { file: "lib/agent/vault-sealed/remote-store.ts", has: /작업 서버는 DB 열쇠를 갖지 않는다/ }] },
  { id: "gov", title: "정부 사이트 로그인은 저장하지 않아요", line: "홈택스 같은 곳은 쓸 때마다 직접 인증해요.",
    basis: [{ file: "lib/agent/run/site-policy.ts", has: /suffix: "go\.kr"[^\n]*saveLogin: false/ }, { file: "lib/agent/vault-api.ts", has: /"site_not_saved"/ }] },
  // 지우는 때 셋(기간 · 끊기 · 탈퇴) — 두 줄이던 것을 하나로
  { id: "erase", title: "저장한 로그인은 이럴 때 지워요", line: `${CONNECTION_KEEP_DAYS}일 미사용 · 연결 해제 · 회원 탈퇴`,
    basis: [{ file: "lib/agent/connections.ts", has: /export const CONNECTION_KEEP_DAYS = \d+;/ }, { file: "lib/agent/vault-api.ts", has: /export function vaultRowExpired/ },
      { file: "lib/agent/connections-service.ts", has: /wipeSiteLogins\(deps\.vault, / }, { file: "lib/agent/site-login-wipe.ts", has: /await store\.remove\(owner, row\.id\)/ }, { file: "lib/account-delete.ts", has: /removeAgentVaultFor\(/ }] },
  { id: "alias", title: "맡긴 일을 할 때 이메일 주소는 넘기지 않아요", line: "누구의 일인지는 이름 없는 표시로만 구분해요.",
    basis: [{ file: "lib/agent/remote/token.ts", has: /export async function ownerAlias/ }] },
  { id: "chat-history", title: "대화 기록은 계정에도 둬요", line: `다른 기기에서도 보여요. 계정에 둔 대화는 마지막 말로부터 ${RETENTION_DAYS.talkHistory}일이 지나면 지워요.`,
    basis: [{ file: "wrangler.jsonc", has: /"TALK_HISTORY_ENABLED": "1"/ }, { file: "lib/talk/history.ts", has: /keepDays: 180,/ }, { file: "lib/retention/rules.ts", has: /talkHistory: 180,/ }, { file: "lib/talk/history.ts", has: /this\.store\.prune\(/ }] },
];
