-- 놀이 요소 · 통화 통계(2026-12-07, 운영 적용은 사장님 OK 뒤 · 그때까지 PLAY_STATS_ENABLED 꺼짐).
-- 근거: 참고 앱 usage/status 의 energy_pct · 젤리 · 레벨 · XP 와 캐릭터 영상 통화 통계(명세 00a 4장 · 8장). 셈은 서버가 한다(lib/play/stats.ts).
-- 계정 하나에 한 줄 — 숫자만(대화 글 · 통화 소리 없음). 탈퇴하면 지운다(lib/account-delete.ts). 반복 실행 안전.
create table if not exists public.play_stats (
  owner_hash text primary key,
  xp integer not null default 0 check (xp >= 0),
  jelly integer not null default 0 check (jelly >= 0),
  day text not null default '',
  turns_today integer not null default 0 check (turns_today >= 0),
  attended_day text,
  call_jelly_today integer not null default 0 check (call_jelly_today >= 0),
  calls integer not null default 0 check (calls >= 0),
  call_seconds bigint not null default 0 check (call_seconds >= 0),
  stall_seconds bigint not null default 0 check (stall_seconds >= 0),
  updated_at timestamptz not null default now()
);
alter table public.play_stats enable row level security;
revoke all on public.play_stats from public, anon, authenticated;
grant select, insert, update, delete on public.play_stats to service_role;
