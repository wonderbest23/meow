-- 신청(lib/apply) — 사무실 계약 신청 · 세무사 상담 신청. 새 표 하나(기존 표는 바꾸지 않는다). 서비스 열쇠로만 접근. 반복 실행 안전.
-- 운영 적용은 사장님 OK 뒤(한 개씩), 스위치 APPLY_REQUEST_ENABLED 를 켜기 전에. 처리방침 글도 먼저(PR 본문 초안).
--
-- apply_requests  신청 한 줄 = 신청 한 건
--   owner_hash   신청한 계정(식별 해시) · card_id 대화의 신청 카드 번호(같은 카드로 두 번 눌러도 한 건 — 유일 제약)
--   kind         office(사무실 계약) · tax(세무사 상담)
--   answers      신청서 칸 값(lib/apply/fields.ts 표의 칸만 — 이름 · 휴대폰 · 이메일 · 업종 · 지역 …). 코드가 표에 없는 칸 · 비밀 모양 값을 먼저 거른다
--   consent_version · consented_at  두 동의(개인정보 수집 · 이용 / 업체 · 세무사 제공)를 체크한 글 버전과 시각
--   state        new(새 신청) · contacted(연락함) · handed(넘김) · done(끝) — 운영자만 옮긴다(코드가 조건부 갱신)
--   memo         운영자 메모
-- 탈퇴하면 그 계정의 신청을 지운다(lib/account-delete.ts).
create table if not exists public.apply_requests (
  id               text primary key,
  owner_hash       text not null,
  card_id          text not null,
  kind             text not null,
  answers          jsonb not null default '{}'::jsonb,
  consent_version  text not null,
  consented_at     timestamptz not null,
  state            text not null default 'new',
  memo             text not null default '',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
do $$ begin
  alter table public.apply_requests add constraint apply_requests_kind check (kind in ('office', 'tax'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.apply_requests add constraint apply_requests_state check (state in ('new', 'contacted', 'handed', 'done'));
exception when duplicate_object then null; end $$;
do $$ begin
  -- 크기 상한(칸 글자 수는 코드가 먼저 막고, 표도 크기로 한 번 더)
  alter table public.apply_requests add constraint apply_requests_sizes check (pg_column_size(answers) < 8000 and char_length(memo) <= 1000 and char_length(card_id) between 6 and 120);
exception when duplicate_object then null; end $$;
create unique index if not exists apply_requests_owner_card on public.apply_requests (owner_hash, card_id);
create index if not exists apply_requests_owner on public.apply_requests (owner_hash, created_at desc);
create index if not exists apply_requests_created on public.apply_requests (created_at desc);
alter table public.apply_requests enable row level security;
revoke all on public.apply_requests from public, anon, authenticated;
grant all on public.apply_requests to service_role;
