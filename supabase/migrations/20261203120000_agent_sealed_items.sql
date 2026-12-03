-- 실행형 에이전트의 봉인된 금고 — 손님이 '다음부터 자동으로 로그인'에 동의해 맡긴 사이트 로그인(아이디 · 비밀번호)과 로그인 상태(쿠키 묶음).
-- 이 표에는 암호문만 들어간다: 내용은 항목마다 다른 데이터 키(AES-256-GCM)로 잠그고, 데이터 키는 워커 비밀값 AGENT_VAULT_KEY 로 감싼다(lib/agent/vault-sealed/crypto.ts).
-- 카드 번호 원문은 받지 않는다(kind 에 자리가 없다). 손님이 지우면 줄을 실제로 지운다. 반복 실행 안전.
create table if not exists public.agent_sealed_items (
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
  alter table public.agent_sealed_items add constraint agent_sealed_items_kind check (kind in ('login','session'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.agent_sealed_items add constraint agent_sealed_items_one_per_site unique (owner_id, site, kind);
exception when duplicate_object or duplicate_table then null; end $$;
create index if not exists agent_sealed_items_owner on public.agent_sealed_items (owner_id);
alter table public.agent_sealed_items enable row level security;
revoke all on public.agent_sealed_items from public, anon, authenticated;
grant all on public.agent_sealed_items to service_role;
