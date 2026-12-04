-- 앱 푸시(아이폰 · 안드로이드) — 기기 칸과 진행 표시(운영 적용은 사장님 OK 뒤 · 그때까지 PUSH_ENABLED 꺼짐).
-- 기기 표 push_devices 는 웹 푸시 PR(#596)의 표를 그대로 쓴다(같은 표 · 다른 줄: provider 'apns' | 'fcm' | 'webpush').
-- 여기서는 앱만 쓰는 칸을 더한다 — 참고 앱 기기 등록(명세 04 1-8): 진행 알림을 보여 줄 수 있나(task_progress),
--   아이폰 진행 표시 시작 토큰(start_token), 앱이 받은 알림을 견주는 계정 꼬리표(account_tag).
-- 진행 표시 맞추기(명세 04 2-6): 앱을 열면 서버의 진행 중 표시 목록과 맞춘다 — push_progress_displays.
-- 토큰은 로그 · 화면에 내보내지 않는다. 서비스 열쇠로만 접근. 탈퇴하면 지운다(lib/push/rows-delete.ts + on delete cascade). 반복 실행 안전.
-- 순서: push_devices 를 만드는 마이그레이션(#596)을 먼저 적용한다 — 없으면 칸이 빠진 채 지나가지 않게 멈춘다.
do $$ begin
  if to_regclass('public.push_devices') is null then
    raise exception 'push_devices 표가 없어요 — 웹 푸시 마이그레이션(push_devices)을 먼저 적용하세요';
  end if;
end $$;

alter table public.push_devices add column if not exists start_token   text;
alter table public.push_devices add column if not exists task_progress boolean not null default false;
alter table public.push_devices add column if not exists account_tag   text not null default '';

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

alter table public.push_progress_displays enable row level security;
revoke all on public.push_progress_displays from public, anon, authenticated;
grant all on public.push_progress_displays to service_role;
