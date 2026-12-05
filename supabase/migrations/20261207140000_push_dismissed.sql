-- 알림 남은 규칙(명세 04): 손님이 밀어서 지운 작업 알림 기억(48시간 — 참고 앱 TaskProgressDismissReceiver · ny7.java:450–455). 광고 수신 동의는 #644(push_promo_consent)가 맡는다.
-- 새 표 하나 — 기존 운영 표 · 결제 · 약관 표를 바꾸지 않는다. 서비스 열쇠로만. 반복 실행 안전. 운영 적용은 #596(push_devices) 뒤, 스위치 WEB_PUSH_ENABLED 를 켜기 전에.
create table if not exists public.push_dismissed (
  device_id  text not null references public.push_devices(device_id) on delete cascade,
  slot       text not null check (char_length(slot) between 1 and 100),
  until_at   timestamptz not null,
  primary key (device_id, slot)
);
create index if not exists push_dismissed_until_idx on public.push_dismissed (until_at);
alter table public.push_dismissed enable row level security;
revoke all on public.push_dismissed from public, anon, authenticated;
grant select, insert, update, delete on public.push_dismissed to service_role;
