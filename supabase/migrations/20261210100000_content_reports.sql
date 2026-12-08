-- 신고(다른 계정 · 공개 홈페이지) — 새 표 하나(기존 표는 바꾸지 않는다). lib/reports/reports.ts
-- 서비스 열쇠로만 접근. 반복 실행 안전. 운영 적용은 사장님 OK 뒤(한 개씩), 적용한 다음 스위치 CONTENT_REPORTS_TABLE=1.
-- 적용 전(스위치 꺼짐)에는 신고가 운영 알림 메일 · 서버 기록으로만 접수된다 — 앱은 그대로 돈다.
--
-- 줄 하나 = 신고 한 건.
--   reporter_hash  신고한 계정의 해시(로그인 전 방문자면 null) — 메일 · 이름 같은 연락처는 두지 않는다
--   target_kind    friend 친구 · 친구 요청 · invite 친구 초대 링크를 보낸 사람 · homepage 공개 홈페이지
--   target_ref     사람이면 상대 계정 해시, 홈페이지면 공개 주소(slug)
--   target_label   신고할 때 보인 이름(상대가 적은 이름 · 가게 이름, 80자까지)
--   reason         spam · abuse · sexual · fraud · other
--   memo           신고한 사람이 적은 선택 메모(500자까지)
--   status         open 새 신고 · handled 운영자가 처리함
-- 탈퇴하면 그 계정이 보낸 신고의 reporter_hash 를 지우고(신고 기록은 남긴다), 그 계정을 가리킨 줄은 그대로 둔다(lib/account-delete.ts).
create table if not exists public.content_reports (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  reporter_hash text,
  target_kind   text not null,
  target_ref    text not null,
  target_label  text not null default '',
  reason        text not null,
  memo          text not null default '',
  status        text not null default 'open',
  handled_at    timestamptz
);
do $$ begin
  alter table public.content_reports add constraint content_reports_target_kind check (target_kind in ('friend', 'invite', 'homepage'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.content_reports add constraint content_reports_reason check (reason in ('spam', 'abuse', 'sexual', 'fraud', 'other'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.content_reports add constraint content_reports_status check (status in ('open', 'handled'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.content_reports add constraint content_reports_memo check (char_length(memo) <= 500);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.content_reports add constraint content_reports_label check (char_length(target_label) <= 80);
exception when duplicate_object then null; end $$;
create index if not exists content_reports_created_at on public.content_reports (created_at desc);
create index if not exists content_reports_reporter_hash on public.content_reports (reporter_hash);
alter table public.content_reports enable row level security;
revoke all on public.content_reports from public, anon, authenticated;
grant all on public.content_reports to service_role;
