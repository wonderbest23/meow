-- 알림 받을 기기(웹 푸시 · 앱 푸시 같은 표) — 저장소 밖 명세 06 의 6-3 SQL 의 push_devices 그대로.
-- 이 PR 은 웹 푸시(platform 'web' · provider 'webpush')만 쓴다. 앱 증명 키 표 · 작업 알림 수단 이름 바꾸기(ios_push → app_push)는 앱 푸시 PR 몫.
-- 서비스 열쇠로만 접근. 반복 실행 안전. 운영 적용은 사장님 OK 뒤(한 개씩), 스위치 WEB_PUSH_ENABLED 를 켜기 전에.
create table if not exists public.push_devices (
  device_id      text primary key,                 -- 앱 · 브라우저가 처음 실행 때 만든 무작위 id(기기 식별자 아님)
  user_id        uuid not null references auth.users(id) on delete cascade,
  platform       text not null,                    -- 'ios' | 'android' | 'web'
  provider       text not null,                    -- 'fcm' | 'apns' | 'webpush'
  token          text not null,                    -- FCM/APNs 토큰 또는 웹 푸시 endpoint (로그 · 화면에 내보내지 않음)
  webpush_keys   jsonb,                            -- 웹 푸시만: { p256dh, auth }
  app_build      text,
  content_hidden boolean not null default false,
  attested       boolean not null default false,   -- App Attest / Play Integrity 통과
  created_at     timestamptz not null default now(),
  last_seen_at   timestamptz not null default now(),
  disabled_at    timestamptz,                      -- 보내기 실패(토큰 무효) · 로그아웃
  disabled_why   text
);
create index if not exists push_devices_user_idx on public.push_devices (user_id) where disabled_at is null;
do $$ begin
  alter table public.push_devices add constraint push_devices_platform check (platform in ('ios','android','web'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.push_devices add constraint push_devices_provider check (provider in ('fcm','apns','webpush'));
exception when duplicate_object then null; end $$;

alter table public.push_devices enable row level security;
revoke all on public.push_devices from public, anon, authenticated;
grant all on public.push_devices to service_role;
