-- 이름 붙은 큰 일(2026-12-07, 운영 적용은 사장님 OK 뒤 · 그때까지 TALK_HANDOFF_ENABLED 꺼짐).
-- 근거: 참고 앱 handoffs/{이름}/plan.md · log.md · result.md(명세 02 §8) — 계획 · 진행 기록 · 결과 세 장 + 결과 확인함 배지 + 같은 동작 번호 한 번만.
-- 한 줄 = 계정 해시 · 이름(계정 안에서 하나) · 상태 · 계획 · 기록 줄 · 결과 · 확인함 · 이어 둔 서버 작업 번호 · 최근 동작 번호.
-- 글은 넣기 전에 개인정보를 가린다(lib/handoff/handoffs.ts). 탈퇴하면 지운다(lib/account-delete.ts). 반복 실행 안전.
create table if not exists public.talk_handoffs (
  owner_hash text not null,
  name text not null,
  status text not null default 'running',
  plan text not null default '',
  log jsonb not null default '[]'::jsonb,
  result text,
  acknowledged boolean not null default false,
  run_id text,
  action_ids jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner_hash, name)
);
do $$ begin
  alter table public.talk_handoffs add constraint talk_handoffs_status check (status in ('running', 'done', 'failed', 'cancelled'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.talk_handoffs add constraint talk_handoffs_sizes check (char_length(name) <= 60 and char_length(plan) <= 8000 and char_length(coalesce(result, '')) <= 8000 and char_length(coalesce(run_id, '')) <= 80);
exception when duplicate_object then null; end $$;
create index if not exists talk_handoffs_run on public.talk_handoffs (run_id) where run_id is not null;
create index if not exists talk_handoffs_owner_updated on public.talk_handoffs (owner_hash, updated_at desc);

alter table public.talk_handoffs enable row level security;
revoke all on public.talk_handoffs from public, anon, authenticated;
grant select, insert, update, delete on public.talk_handoffs to service_role;
