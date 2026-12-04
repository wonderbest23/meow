-- 휴대폰 금고 열쇠 — 계정 공개키와 허락(위임) 상태(2026-12-06, 운영 적용은 사장님 OK 뒤 · 그때까지 PHONE_VAULT_ENABLED 꺼짐).
-- 근거: 참고 앱 금고(명세 03 3-1 · 3-4) — 마스터 키는 휴대폰이 만들고 휴대폰에만 둔다. 서버에는 공개키(서명 · 기록)와 key_id 만 등록한다
--       (등록이 먼저, 키체인 쓰기는 그다음). 허락 기간 1~30일 · 끄기 · 다시 켜기는 '마지막 조작이 이긴다'.
-- 이 표에는 비밀이 없다(공개키 · 시각 · 일수). 금고 내용(암호문)은 기존 agent_sealed_items 에 그대로 들어간다(key_version 'p<key_id>').
-- 서비스 열쇠로만 접근. 탈퇴하면 지운다(lib/push/rows-delete.ts + on delete cascade). 반복 실행 안전.
create table if not exists public.agent_vault_account_keys (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  key_id      text not null,
  sign_pk     text not null,
  log_pk      text not null,
  created_at  timestamptz not null default now(),
  replaced_at timestamptz
);

create table if not exists public.agent_vault_delegation (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  days        integer not null default 30,
  off_at      timestamptz,
  resumed_at  timestamptz,
  granted_at  timestamptz,
  not_after   timestamptz,
  updated_at  timestamptz not null default now()
);
do $$ begin
  alter table public.agent_vault_delegation add constraint agent_vault_delegation_days check (days between 1 and 30);
exception when duplicate_object then null; end $$;

alter table public.agent_vault_account_keys enable row level security;
alter table public.agent_vault_delegation enable row level security;
revoke all on public.agent_vault_account_keys, public.agent_vault_delegation from public, anon, authenticated;
grant all on public.agent_vault_account_keys, public.agent_vault_delegation to service_role;
