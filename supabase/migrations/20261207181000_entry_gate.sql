-- 입장 제한(2026-12-07, 운영 적용은 사장님 OK 뒤 · 그때까지 ENTRY_GATE_ENABLED 꺼짐).
-- 근거: 참고 앱 입장 제한 — 초대 코드 · "지금은 이용자가 많아 입장할 수 없어요"(명세 00a 8장). 지역 대기 명단은 계정 · 보안 PR(#643).
-- 초대 코드는 SHA-256 해시만 둔다(코드 글 없음). 통과 표는 계정 하나에 한 줄. 쓰던 사람 표는 최근 시각 한 칸(대화 차례마다 바꿈).
-- 탈퇴하면 계정 줄이 따라 지워진다(auth.users 참조). 반복 실행 안전.
create table if not exists public.entry_invite_codes (
  code_hash text primary key check (code_hash ~ '^[0-9a-f]{64}$'),
  max_uses integer not null default 1 check (max_uses between 1 and 100000),
  used integer not null default 0 check (used >= 0),
  expires_at timestamptz,
  note text check (char_length(coalesce(note, '')) <= 80),
  created_at timestamptz not null default now()
);
create table if not exists public.entry_passes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  via text not null check (via in ('invite', 'operator')),
  at timestamptz not null default now()
);
create table if not exists public.entry_active (
  user_id uuid primary key references auth.users(id) on delete cascade,
  seen_at timestamptz not null default now()
);
create index if not exists entry_active_seen on public.entry_active (seen_at desc);

-- 코드 하나 쓰기 — 남은 횟수 · 끝나는 날을 한 번에 보고 올린다(동시에 둘이 와도 상한을 넘지 않는다)
create or replace function public.entry_use_invite(p_hash text) returns boolean
language plpgsql security definer set search_path = public as $$
declare hit integer;
begin
  update public.entry_invite_codes set used = used + 1
    where code_hash = p_hash and used < max_uses and (expires_at is null or expires_at > now());
  get diagnostics hit = row_count;
  return hit = 1;
end;
$$;

alter table public.entry_invite_codes enable row level security;
alter table public.entry_passes enable row level security;
alter table public.entry_active enable row level security;
revoke all on public.entry_invite_codes, public.entry_passes, public.entry_active from public, anon, authenticated;
grant select, insert, update, delete on public.entry_invite_codes, public.entry_passes, public.entry_active to service_role;
revoke all on function public.entry_use_invite(text) from public, anon, authenticated;
grant execute on function public.entry_use_invite(text) to service_role;
