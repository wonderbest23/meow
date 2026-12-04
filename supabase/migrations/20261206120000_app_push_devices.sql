-- 앱 푸시 — 기기 등록과 진행 표시(2026-12-06, 운영 적용은 사장님 OK 뒤 · 그때까지 PUSH_ENABLED 꺼짐).
-- 근거: 참고 앱 기기 등록(device_id · token · platform · app_build · 진행 알림 가능 · 내용 숨김, 로그아웃이면 지움)과
--       진행 표시 맞추기(앱을 열면 서버의 진행 중 표시 목록과 맞춘다) — 명세 04 1-8 · 2-6.
-- 토큰은 로그 · 화면에 내보내지 않는다. 서비스 열쇠로만 접근. 탈퇴하면 지운다(lib/push/rows-delete.ts + on delete cascade). 반복 실행 안전.
create table if not exists public.push_devices (
  device_id      text primary key,
  user_id        uuid not null references auth.users(id) on delete cascade,
  platform       text not null,
  token          text not null,
  start_token    text,
  app_build      text,
  task_progress  boolean not null default false,
  content_hidden boolean not null default false,
  account_tag    text not null,
  created_at     timestamptz not null default now(),
  last_seen_at   timestamptz not null default now(),
  disabled_at    timestamptz,
  disabled_why   text
);
create index if not exists push_devices_user_idx on public.push_devices (user_id);
do $$ begin
  alter table public.push_devices add constraint push_devices_platform check (platform in ('ios','android'));
exception when duplicate_object then null; end $$;

-- 진행 표시 하나(작업 하나 × 기기 하나) — 아이폰 잠금 화면 진행 표시의 갱신 토큰과 마지막으로 보낸 내용
create table if not exists public.push_progress_displays (
  device_id      text not null references public.push_devices(device_id) on delete cascade,
  display_id     text not null,
  user_id        uuid not null references auth.users(id) on delete cascade,
  activity_token text,
  stamp          bigint not null default 0,
  content        jsonb,
  ended_at       timestamptz,
  updated_at     timestamptz not null default now(),
  primary key (device_id, display_id)
);
create index if not exists push_progress_displays_user_idx on public.push_progress_displays (user_id, display_id);

alter table public.push_devices enable row level security;
alter table public.push_progress_displays enable row level security;
revoke all on public.push_devices, public.push_progress_displays from public, anon, authenticated;
grant all on public.push_devices, public.push_progress_displays to service_role;
