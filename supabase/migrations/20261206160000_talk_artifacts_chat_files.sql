-- 보관함에 대화에서 나온 파일(서류 묶음 zip · 서버 브라우저 화면 캡처)도 쌓는다(2026-12-06 초안 — 사장님 OK 뒤 적용, 20261206150000_talk_artifacts.sql 다음). 반복 실행 안전.
-- 적용해도 저장 코드는 환경값 TALK_ARTIFACTS_ENABLED=1 + 운영자 계정일 때만 쓴다(lib/artifacts/server.ts).
--
-- talk_artifacts.kind   + bundle(서류 묶음 zip) · capture(화면 캡처 그림 — png · jpeg · webp 만, 저장 코드 lib/artifacts/archive.ts 가 바이트 머리로 확인)
-- talk_artifacts.chat_key  대화의 어느 카드에서 나왔는지(묶음 = 서류 목록 번호 · 캡처 = 카드 번호, 80자까지) — 보관함 '대화에서 보기'가 그 카드를 찾는다.
--                          같은 카드에서 두 번 오면 새 줄을 만들지 않는다(저장 코드).
-- 크기: 판 내용 상한은 앞 마이그레이션 그대로(3,000,000자 — 묶음 · 캡처 2MB 의 base64 포함).
-- 보관: 회원 탈퇴 때 그 계정 줄을 모두 지운다(lib/account-delete.ts → lib/artifacts/store.ts removeArtifactRows — 표가 같아 바뀐 것 없음).
alter table public.talk_artifacts add column if not exists chat_key text;
-- in_tab  미니앱을 서랍(탭) 줄에 두는가 — 미니앱 ⋯ 시트 '탭에서 빼기'(참고 앱 실측 12-8 · 12-1-a). 기본은 둔다
alter table public.talk_artifacts add column if not exists in_tab boolean not null default true;

alter table public.talk_artifacts drop constraint if exists talk_artifacts_kind;
alter table public.talk_artifacts add constraint talk_artifacts_kind check (kind in ('document','image','miniapp','bundle','capture'));

do $$ begin
  alter table public.talk_artifacts add constraint talk_artifacts_chat_key check (chat_key is null or char_length(chat_key) between 1 and 80);
exception when duplicate_object then null; end $$;
create index if not exists talk_artifacts_chat_key_idx on public.talk_artifacts (owner_hash, chat_key) where chat_key is not null;
