-- 금고형 로그인의 새 종류 — 사이트 2단계 인증 키(totp) · 네이버 메일 앱 비밀번호(app_password) · 서비스 API 키(api_key) · 주소(address) · 전화번호(phone).
-- 기존 표 agent_sealed_items 의 kind 제약('login','session')을 바꾸지 않으려고 같은 모양의 새 표를 둔다(사이트 아이디 · 비밀번호는 기존 표의 login 줄).
-- 이 표에도 암호문만 들어간다: 항목마다 다른 데이터 키(AES-256-GCM), 데이터 키는 작업 서버의 AGENT_VAULT_KEY 로 감싼다(lib/agent/vault-sealed/crypto.ts).
-- 2단계 키 시드는 이 표 밖으로 나가지 않는다 — 작업 서버의 금고가 6자리 코드만 만든다(lib/agent/vault-login/totp.ts).
-- 주소 · 전화는 이름(label)마다 여러 개. 손님이 지우거나 탈퇴하면 줄을 실제로 지운다. 스위치 AGENT_VAULT_LOGIN_ENABLED="1" 일 때만 쓴다. 반복 실행 안전.
create table if not exists public.agent_vault_items (
  id uuid primary key,
  owner_id text not null,
  site text not null,
  kind text not null,
  label text not null default '',
  key_version text not null,
  wrapped_key text not null,
  wrap_nonce text not null,
  ciphertext text not null,
  nonce text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
do $$ begin
  alter table public.agent_vault_items add constraint agent_vault_items_kind check (kind in ('totp','app_password','api_key','address','phone'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.agent_vault_items add constraint agent_vault_items_one_per_slot unique (owner_id, site, kind, label);
exception when duplicate_object or duplicate_table then null; end $$;
create index if not exists agent_vault_items_owner on public.agent_vault_items (owner_id);
alter table public.agent_vault_items enable row level security;
revoke all on public.agent_vault_items from public, anon, authenticated;
grant all on public.agent_vault_items to service_role;
