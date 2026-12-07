-- 자율 채팅 대화 기록 — 되감기 기록 번호(2026-12-05 초안 — 사장님 OK 뒤 적용). 20261205130000_talk_history.sql 뒤에. 반복 실행 안전.
-- 적용해도 저장 코드는 환경값 TALK_SEQ_ENABLED=1 일 때만 이 칸을 읽고 쓴다(그 전에는 지금과 같음). lib/talk/seq.ts · lib/talk/history-supabase.ts
--
-- talk_threads.log_epoch         대화 기록 번호 체계. 되감으면 1 늘어난다 — 화면은 이 값이 바뀌면 기기 기록을 버리고 서버 것을 다시 받는다(명세 02 §3-2 `B/eq2.java:926`).
-- talk_threads.rewind_floor_seq  마지막으로 되감은 대상 말 번호(명세 02 §3-2 방 요약 rewind_floor_seq). 없으면 0.
alter table public.talk_threads add column if not exists log_epoch integer not null default 1;
alter table public.talk_threads add column if not exists rewind_floor_seq bigint not null default 0;
do $$ begin
  alter table public.talk_threads add constraint talk_threads_log_epoch check (log_epoch >= 1);
exception when duplicate_object then null; end $$;
