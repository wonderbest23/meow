-- 홈페이지 문의 AI 답 초안(lib/cs-reply) — 2026-12-20. 스위치 CS_REPLY_ENABLED 가 꺼져 있으면 읽지도 쓰지도 않는다. 반복 실행 안전.
--   cs_reply_sites   홈페이지마다 켬 · 끔과 켠 사장님의 재위탁 동의 기록(판 · 계정 · 시각). 홈페이지가 지워지면 함께 지워진다.
--   inquiry_replies  문의마다 손님이 본 안내 판 · 손님의 선택(notice · consent · refused) · 초안 · 상태 · 보낸 방법.
--                    보낸 글(사장님이 고친 글)은 적지 않는다. 문의가 지워지면(보관 기간 · 계정 삭제) 함께 지워진다.
create table if not exists public.cs_reply_sites (
  site_id uuid primary key references public.landing_sites(id) on delete cascade,
  enabled boolean not null default false,
  owner_consent_version text,
  consented_user_id uuid,
  enabled_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.inquiry_replies (
  lead_id uuid primary key references public.landing_leads(id) on delete cascade,
  site_id uuid not null references public.landing_sites(id) on delete cascade,
  notice_version text not null,
  ai_choice text not null,
  status text not null default 'pending',
  draft text,
  need text not null default 'none',
  reasons jsonb not null default '[]'::jsonb,
  unknown jsonb not null default '[]'::jsonb,
  model text,
  attempts integer not null default 0,
  regenerations integer not null default 0,
  lease_until timestamptz,
  error_code text,
  drafted_at timestamptz,
  sent_via text,
  sent_edited boolean,
  sent_at timestamptz,
  rev integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$ begin
  alter table public.inquiry_replies add constraint inquiry_replies_ai_choice_check check (ai_choice in ('notice', 'consent', 'refused'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.inquiry_replies add constraint inquiry_replies_status_check check (status in ('pending', 'drafting', 'ready', 'failed', 'refused', 'skipped'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.inquiry_replies add constraint inquiry_replies_need_check check (need in ('none', 'owner'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.inquiry_replies add constraint inquiry_replies_sent_via_check check (sent_via is null or sent_via in ('sms', 'email'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.inquiry_replies add constraint inquiry_replies_sizes_check check (
    coalesce(char_length(draft), 0) <= 2000 and char_length(notice_version) <= 40 and coalesce(char_length(error_code), 0) <= 40
    and attempts >= 0 and regenerations >= 0 and rev >= 0
    and jsonb_typeof(reasons) = 'array' and jsonb_typeof(unknown) = 'array'
  );
exception when duplicate_object then null; end $$;

-- 초안 줄의 홈페이지 번호 = 그 문의의 홈페이지 번호 — 이 표의 트리거가 막는다. 기존 표(landing_leads)에는 색인 · 제약을 더하지 않는다(새 표 안에서 끝낸다).
create or replace function public.inquiry_replies_same_site()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.landing_leads lead where lead.id = new.lead_id and lead.site_id = new.site_id) then
    raise exception 'inquiry_replies.site_id must match its landing_leads.site_id' using errcode = '23503';
  end if;
  return new;
end;
$$;
revoke all on function public.inquiry_replies_same_site() from public, anon, authenticated;
drop trigger if exists inquiry_replies_same_site on public.inquiry_replies;
create trigger inquiry_replies_same_site before insert or update of lead_id, site_id on public.inquiry_replies
  for each row execute function public.inquiry_replies_same_site();
-- 손님이 거부한 문의는 초안이 없고 '준비됨'이 아니다
do $$ begin
  alter table public.inquiry_replies add constraint inquiry_replies_refused_check check (ai_choice <> 'refused' or (draft is null and status <> 'ready'));
exception when duplicate_object then null; end $$;
-- '확인할 것'(unknown)의 크기 — 코드 상한(lib/cs-reply/config.ts unknownItems 3 · unknownChars 40)보다 넉넉히, 끝없이 커지지 않게
do $$ begin
  alter table public.inquiry_replies add constraint inquiry_replies_unknown_size_check check (
    case when jsonb_typeof(unknown) = 'array' then jsonb_array_length(unknown) <= 5 and octet_length(unknown::text) <= 1000 else false end
  );
exception when duplicate_object then null; end $$;

create index if not exists inquiry_replies_site_idx on public.inquiry_replies (site_id, created_at desc);

alter table public.cs_reply_sites enable row level security;
alter table public.inquiry_replies enable row level security;
revoke all on public.cs_reply_sites from public, anon, authenticated;
revoke all on public.inquiry_replies from public, anon, authenticated;
grant all on public.cs_reply_sites to service_role;
grant all on public.inquiry_replies to service_role;
