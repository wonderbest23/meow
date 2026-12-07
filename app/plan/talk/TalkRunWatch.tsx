"use client";

import { useEffect, useRef } from "react";
import { readRunOnce, watchRun, workOutcome, type WatchedRun } from "../../../lib/agent/remote/run-watch";
import type { WorkPatch } from "./TalkCards";

/*
 * 그리지 않는 부품 — 아직 끝나지 않은 일 카드(작업 번호가 있고 결과가 없는 것)마다 하나. 마지막 카드가 아니어도, 실시간 통로가 끊겼어도 돈다.
 * 몇 초마다 오늘창업 서버에 그 일의 상태를 물어(lib/agent/remote/run-watch.ts) 도는 중이면 걸음을 일 카드에 넘기고(생각하는 중 덩어리의 줄 — onState), 끝났으면 일 카드에 결과를 적는다
 * (→ Talk 의 saveWork 가 결과 차례를 줄 세운다 — 한 작업에 한 번). 작업 서버의 알림이 오지 않아도 결과가 대화에 온다.
 */
export function TalkRunWatch({ cardId, runId, onWork, onLine }: { cardId: string; runId: string; onWork(cardId: string, patch: WorkPatch): void; /** 도는 중의 상태 한 줄(없으면 null) */ onLine(runId: string, text: string | null): void }) {
  const notify = useRef({ onWork, onLine });
  useEffect(() => { notify.current = { onWork, onLine }; });
  useEffect(() => {
    const watch = watchRun({
      read: () => readRunOnce(runId),
      clock: { after: (fn, ms) => { const timer = window.setTimeout(fn, ms); return () => window.clearTimeout(timer); } },
      doc: document,
      onLine: (text) => notify.current.onLine(runId, text),
      onState: (run) => notify.current.onWork(cardId, { run }),
      onEnd: (run: WatchedRun) => notify.current.onWork(cardId, { at: Date.now(), outcome: workOutcome(run), run }),
    });
    return () => watch.stop();
  }, [cardId, runId]);
  return null;
}
