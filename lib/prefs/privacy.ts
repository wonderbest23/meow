import { CONNECTION_KEEP_DAYS } from "../agent/connections";

/*
 * 개인정보 · 보안 안내 한 장 — 내 설정(/plan/my)에 보인다. 저장소의 실제 구현과 맞는 말만 적는다(과장 금지).
 * 줄마다 근거(basis: 파일 + 그 파일에 있어야 하는 글)를 붙여 둔다 — 구현이 바뀌어 근거가 사라지면 규칙 시험(scripts/prefs-autonomy.test.ts)이 떨어지고, 그때 안내도 고친다.
 * 적지 않은 것: '안전하다 · 유출되지 않는다' 같은 약속(구현이 보여 주는 것은 '무엇을 어디에 어떻게 두는가'까지다).
 */
export type PrivacyFact = { id: string; title: string; line: string; basis: ReadonlyArray<{ file: string; has: RegExp }> };

export const PRIVACY_FACTS: ReadonlyArray<PrivacyFact> = [
  { id: "no-password", title: "비밀번호는 저장하지 않아요", line: "아이디 · 비밀번호 · 인증번호는 직접 넣으시고, 금고는 비밀번호를 받지 않아요.",
    basis: [{ file: "lib/agent/vault-api.ts", has: /아이디 · 비밀번호\(login\)는 받지 않는다/ }, { file: "lib/agent/vault-api.ts", has: /"kind_not_allowed"/ }] },
  { id: "sealed", title: "연결한 로그인은 잠가서 둬요", line: "항목마다 다른 열쇠로 암호화(AES-256-GCM)하고, DB에는 암호문만 있어요.",
    basis: [{ file: "lib/agent/vault-sealed/crypto.ts", has: /AES-GCM/ }, { file: "supabase/migrations/20261203120000_agent_sealed_items.sql", has: /ciphertext text not null/ }] },
  { id: "key-apart", title: "여는 열쇠는 따로 있어요", line: "암호문은 DB에, 여는 열쇠는 일을 하는 작업 서버에만 있어요.",
    basis: [{ file: "lib/agent/vault-api.ts", has: /이 서버에는 금고 열쇠\(AGENT_VAULT_KEY\)가 없다/ }, { file: "lib/agent/vault-sealed/remote-store.ts", has: /작업 서버는 DB 열쇠를 갖지 않는다/ }] },
  { id: "gov", title: "정부 사이트는 저장하지 않아요", line: "홈택스 같은 정부 사이트의 로그인은 두지 않아요. 쓸 때마다 직접 인증해요.",
    basis: [{ file: "lib/agent/run/site-policy.ts", has: /suffix: "go\.kr"[^\n]*saveLogin: false/ }, { file: "lib/agent/vault-api.ts", has: /"site_not_saved"/ }] },
  { id: "expire", title: `${CONNECTION_KEEP_DAYS}일 안 쓰면 지워져요`, line: `${CONNECTION_KEEP_DAYS}일 동안 쓰지 않은 연결은 저절로 지워요.`,
    basis: [{ file: "lib/agent/connections.ts", has: /export const CONNECTION_KEEP_DAYS = \d+;/ }, { file: "lib/agent/vault-api.ts", has: /export function vaultRowExpired/ }] },
  { id: "disconnect", title: "끊으면 실제로 지워요", line: "연결을 끊거나 회원 탈퇴를 하면 그 암호문 줄을 지워요.",
    basis: [{ file: "lib/agent/connections-service.ts", has: /wipeSiteLogins\(deps\.vault, / }, { file: "lib/agent/site-login-wipe.ts", has: /await store\.remove\(owner, row\.id\)/ }, { file: "lib/account-delete.ts", has: /removeAgentVaultFor\(/ }] },
  { id: "alias", title: "작업 서버에는 가명으로 가요", line: "작업 서버는 계정 번호 · 이메일 대신 가명으로 손님을 구분해요.",
    basis: [{ file: "lib/agent/remote/token.ts", has: /export async function ownerAlias/ }] },
  { id: "chat-local", title: "대화 기록은 이 기기에 있어요", line: "대화 기록은 서버에 저장하지 않아서 다른 기기에서는 보이지 않아요.",
    basis: [{ file: "lib/talk/storage.ts", has: /window\.localStorage\.setItem\(talkKey\(planId\)/ }] },
];
