-- 자율 채팅(/plan/talk) 기억을 서버에 둔다(2026-12-04 초안 — 사장님 OK 뒤 적용). 서비스 열쇠로만 접근한다. 반복 실행 안전.
-- 적용해도 저장 코드는 환경값 TALK_MEMORY_ENABLED=1 이고 운영자 계정일 때만 쓴다(lib/talk/memory-server.ts).
--
-- talk_memories  기억 하나 = 에피소드(참고 앱 코드의 사실: path · 제목 · 본문 한 덩어리 — edit_episode · delete_episode · memory_archive_now).
--                path        기억 번호(서버가 만든다 — 보기 · 고치기 · 지우기에 쓴다)
--                owner_hash  계정(모든 질의가 이 값을 건다)
--                plan_key    어느 대화에서 나왔는가(사업 번호 — 사업 전은 'new')
--                source_msg  만든 차례의 손님 말 번호 — 같은 차례는 한 줄(지금 정리를 두 번 불러도 하나) · 되돌리기가 이 번호로 지운다
--                quotes      근거 대화(손님이 한 말 그대로, 문자열 배열) — AI 가 만들 때 저장 코드가 손님 말 안에 있는지 확인한다
--                title · content 는 저장 전에 주민등록번호 · 카드 번호 · 비밀번호 모양을 거절한다(lib/talk/pii.ts detectPii)
-- 크기 상한: 제목 60자 · 본문 1,000자 · 근거 4KB(아래 제약). 계정당 300개(넘으면 저장 코드가 거절 — 몰래 지우지 않는다).
-- 지우기: 손님이 하나씩(delete_episode) · 되돌리기(그 뒤 차례의 기억) · 회원 탈퇴 때 그 계정 줄을 모두(lib/account-delete.ts).
create table if not exists public.talk_memories (
  path text primary key,
  owner_hash text not null,
  plan_key text not null default 'new',
  source_msg text,
  title text not null,
  content text not null,
  quotes jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
do $$ begin
  alter table public.talk_memories add constraint talk_memories_owner_source unique (owner_hash, source_msg);
exception when duplicate_object or duplicate_table then null; end $$;
do $$ begin
  alter table public.talk_memories add constraint talk_memories_sizes check (
    char_length(path) between 8 and 64
    and char_length(owner_hash) between 1 and 200
    and char_length(plan_key) between 1 and 120
    and (source_msg is null or char_length(source_msg) between 1 and 100)
    and char_length(title) between 1 and 60
    and char_length(content) between 1 and 1000
    and jsonb_typeof(quotes) = 'array'
    and octet_length(quotes::text) <= 4096
  );
exception when duplicate_object then null; end $$;
create index if not exists talk_memories_owner_created_idx on public.talk_memories (owner_hash, created_at desc);

alter table public.talk_memories enable row level security;
revoke all on public.talk_memories from public, anon, authenticated;
grant all on public.talk_memories to service_role;
