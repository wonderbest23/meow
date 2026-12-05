-- 대화 하루 한도(2026-12-05, 운영 적용은 사장님 OK 뒤 · 그때까지 TALK_DAILY_LIMIT_ENABLED 꺼짐).
-- 근거: 참고 앱 실측 — 하루 한도를 %로 보이고 매일 새벽 4시(한국)에 다시 찬다. 셈은 서버가 한다(lib/talk/daily-limit.ts).
-- 계정 · 창 시작(한국 새벽 4시)마다 한 줄 — 숫자만(대화 글 없음). 결제 표 · 공유 카운터(rate_limits)는 건드리지 않는다. 탈퇴하면 지운다(lib/account-delete.ts). 반복 실행 안전.
create table if not exists public.talk_daily_usage (
  user_id text not null,
  window_start timestamptz not null,
  turns integer not null default 0 check (turns >= 0),
  refunds integer not null default 0 check (refunds >= 0 and refunds <= turns),
  updated_at timestamptz not null default now(),
  primary key (user_id, window_start)
);
alter table public.talk_daily_usage enable row level security;
revoke all on public.talk_daily_usage from public, anon, authenticated;
grant select, insert, update, delete on public.talk_daily_usage to service_role;

-- 한도 안이면 하나 올리고 쓴 양(turns - refunds)을, 넘었으면 -1 을 돌려준다. 한 문장이라 동시에 와도 한도를 넘지 않는다.
create or replace function public.bump_talk_daily_usage(p_user_id text, p_window_start timestamptz, p_allowance integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_used integer;
begin
  if p_allowance is null or p_allowance <= 0 then
    return -1;
  end if;
  insert into public.talk_daily_usage as u (user_id, window_start, turns)
  values (p_user_id, p_window_start, 1)
  on conflict (user_id, window_start) do update
    set turns = u.turns + 1, updated_at = now()
    where u.turns - u.refunds < p_allowance
  returning u.turns - u.refunds into v_used;
  return coalesce(v_used, -1);
end;
$$;

-- 우리 쪽 오류로 끊긴 차례를 하나 돌려준다 — 센 것보다 많이 돌려주지 않는다.
create or replace function public.refund_talk_daily_usage(p_user_id text, p_window_start timestamptz)
returns void
language sql
security definer
set search_path = public
as $$
  update public.talk_daily_usage
     set refunds = least(turns, refunds + 1), updated_at = now()
   where user_id = p_user_id and window_start = p_window_start;
$$;

revoke all on function public.bump_talk_daily_usage(text, timestamptz, integer) from public, anon, authenticated;
revoke all on function public.refund_talk_daily_usage(text, timestamptz) from public, anon, authenticated;
grant execute on function public.bump_talk_daily_usage(text, timestamptz, integer) to service_role;
grant execute on function public.refund_talk_daily_usage(text, timestamptz) to service_role;
