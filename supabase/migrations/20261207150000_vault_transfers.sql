-- 새 기기로 휴대폰 금고 열쇠 옮기기(2026-12-06, 운영 적용은 사장님 OK 뒤 · 그때까지 PHONE_VAULT_ENABLED 꺼짐). 규칙: lib/agent/vault-phone/transfer.ts
-- 근거: 명세 06 7-2 · 03 3-7 — 새 휴대폰과 옛 휴대폰이 6자리 숫자로 서로를 확인하고, 옛 휴대폰이 열쇠를 봉인해 넘긴다.
-- 이 표에는 비밀이 없다: 약속(새 기기 임시 공개키의 해시) · 두 기기의 임시 공개키 · 봉인된 암호문(서버는 열 수 없다) · 상태 · 시각.
-- 한 줄은 10분만 산다(expires_at). 끝난 줄의 암호문은 지운다(sealed_* = null). 서비스 열쇠로만. 탈퇴하면 지운다(lib/push/rows-delete.ts + on delete cascade). 반복 실행 안전.
create table if not exists public.agent_vault_transfers (
  id           uuid primary key,
  user_id      uuid not null references auth.users(id) on delete cascade,
  state        text not null default 'waiting',
  commit_hash  text not null,
  new_device   text,
  old_device   text,
  pk_a         text,
  pk_b         text,
  sealed_nonce text,
  sealed_ct    text,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null,
  updated_at   timestamptz not null default now()
);
do $$ begin
  alter table public.agent_vault_transfers add constraint agent_vault_transfers_state check (state in ('waiting', 'offered', 'revealed', 'sealed', 'done', 'failed', 'expired', 'cancelled', 'declined'));
exception when duplicate_object then null; end $$;
create index if not exists agent_vault_transfers_user_idx on public.agent_vault_transfers (user_id, created_at desc);

alter table public.agent_vault_transfers enable row level security;
revoke all on public.agent_vault_transfers from public, anon, authenticated;
grant all on public.agent_vault_transfers to service_role;
