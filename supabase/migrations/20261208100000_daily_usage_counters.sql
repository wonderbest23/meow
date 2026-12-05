-- 무료 기능 하루 상한(2026-12-05 가격 개편 — 홈페이지 무료). 운영 적용 전에는 코드가 '모름'으로 보고 막는다(열어 두면 손실이 쌓인다).
-- 쓰는 곳: 홈페이지 AI 채우기 하루 3번(kind 'landing-ai-fill', owner = 손님 식별 해시), 무료 계정 사진 올리기 하루 장수 · 바이트(kind 'upload-image', owner = 계정 id).
-- 서버 한 대의 메모리 카운터(rate-limit)는 서버마다 따로 세서 상한이 새고, '세고 → AI 부르고 → 기록' 순서는 동시에 오면 모두 통과했다(독립 검토 2026-12-05).
-- 그래서 AI를 부르기 전에 한 문장으로 자리를 잡고(bump), 실패하면 돌려준다(release). 숫자만 — 글 · 사진 내용은 없다. 탈퇴하면 지운다(lib/account-delete.ts). 반복 실행 안전.
create table if not exists public.daily_usage_counters (
  kind text not null,
  owner text not null,
  day date not null,
  used integer not null default 0 check (used >= 0),
  bytes bigint not null default 0 check (bytes >= 0),
  updated_at timestamptz not null default now(),
  primary key (kind, owner, day)
);
alter table public.daily_usage_counters enable row level security;
revoke all on public.daily_usage_counters from public, anon, authenticated;
grant select, insert, update, delete on public.daily_usage_counters to service_role;

-- 한도 안이면(횟수 < p_limit, 바이트 합 + p_bytes <= p_byte_limit) 하나 올리고 쓴 횟수를, 넘었으면 -1 을 돌려준다.
-- 한 문장(insert … on conflict … where)이라 동시에 와도 한도를 넘지 않는다. p_byte_limit 이 null 이면 바이트는 보지 않는다.
create or replace function public.bump_daily_usage(p_kind text, p_owner text, p_day date, p_limit integer, p_bytes bigint, p_byte_limit bigint)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_used integer;
begin
  if p_limit is null or p_limit <= 0 or coalesce(p_bytes, 0) < 0 then
    return -1;
  end if;
  if p_byte_limit is not null and coalesce(p_bytes, 0) > p_byte_limit then
    return -1;
  end if;
  insert into public.daily_usage_counters as u (kind, owner, day, used, bytes)
  values (p_kind, p_owner, p_day, 1, coalesce(p_bytes, 0))
  on conflict (kind, owner, day) do update
    set used = u.used + 1, bytes = u.bytes + coalesce(p_bytes, 0), updated_at = now()
    where u.used < p_limit and (p_byte_limit is null or u.bytes + coalesce(p_bytes, 0) <= p_byte_limit)
  returning u.used into v_used;
  return coalesce(v_used, -1);
end;
$$;

-- 우리 쪽 실패(AI 오류 · 저장 실패)로 쓰지 못한 자리를 하나 돌려준다 — 0 아래로 내려가지 않는다.
create or replace function public.release_daily_usage(p_kind text, p_owner text, p_day date, p_bytes bigint)
returns void
language sql
security definer
set search_path = public
as $$
  update public.daily_usage_counters
     set used = greatest(0, used - 1), bytes = greatest(0, bytes - coalesce(p_bytes, 0)), updated_at = now()
   where kind = p_kind and owner = p_owner and day = p_day;
$$;

revoke all on function public.bump_daily_usage(text, text, date, integer, bigint, bigint) from public, anon, authenticated;
revoke all on function public.release_daily_usage(text, text, date, bigint) from public, anon, authenticated;
grant execute on function public.bump_daily_usage(text, text, date, integer, bigint, bigint) to service_role;
grant execute on function public.release_daily_usage(text, text, date, bigint) to service_role;
