"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { applyBridgeOp, miniappSrcdoc, miniappWrapper, MINIAPP_SANDBOX, readBridgeMessage, type BridgeOp } from "../lib/artifacts/miniapp";

/*
 * 미니앱 틀 — AI 가 만든 HTML 을 두 겹 가둔 틀(lib/artifacts/miniapp.ts)에 띄운다. 이 부품은 틀과 저장 칸만 맡는다(둘레 화면은 참고 앱 실측 대기).
 *   틀      sandbox "allow-scripts allow-forms" · srcdoc — allow-same-origin 이 없어 출처가 'null'. 쿠키 · 토큰 · 우리 저장소 · 부모 문서에 닿지 못한다
 *   저장 칸  처음 값(initialState)은 앱 문서 안에 굳혀 넣는다. 앱이 쓰면 감싸는 틀이 넘긴 메시지를 이 틀의 창에서 온 것만 받아(readBridgeMessage)
 *           화면 쪽 사본에 반영하고, 결과물 번호가 있으면 모아서 서버(PUT /api/artifacts/[id]/state)에 적는다. 틀로는 아무것도 보내지 않는다
 * 규칙 시험: scripts/artifacts.test.ts · scripts/ui-rules.mjs ⑭(실제 크롬 — 바깥 요청 0 · 쿠키 · 부모 문서 접근 불가 · 저장 칸이 다시 열어도 남음)
 */
export function MiniappFrame({ html, initialState, artifactId, title, onOp, className }: {
  html: string;
  initialState: Record<string, string>;
  /** 있으면 쓰기를 서버 저장 칸에 적는다 */
  artifactId?: string;
  title: string;
  /** 받은 쓰기 하나(시험 · 확인 화면용) */
  onOp?(op: BridgeOp, state: Record<string, string>): void;
  className?: string;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  // 틀 문서는 처음 값으로 한 번만 만든다(쓰기마다 다시 만들면 앱이 처음부터 다시 뜬다)
  const srcdoc = useMemo(() => miniappWrapper(miniappSrcdoc(html, initialState)), [html]); // eslint-disable-line react-hooks/exhaustive-deps
  const state = useRef(initialState);
  const onOpRef = useRef(onOp);
  onOpRef.current = onOp;
  // 듣는 쪽을 먼저 붙이고 나서 틀을 그린다 — 앱이 뜨자마자 쓴 값이 듣기 전에 와서 사라지지 않게(375px 미리보기에서 첫 쓰기가 빠졌다)
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    state.current = initialState;
    let queue: BridgeOp[] = [], timer: ReturnType<typeof setTimeout> | null = null;
    const flush = () => {
      timer = null;
      if (!artifactId || !queue.length) return;
      const ops = queue.splice(0, 50);
      void fetch(`/api/artifacts/${encodeURIComponent(artifactId)}/state`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ops }), keepalive: true }).catch(() => {});
      if (queue.length) timer = setTimeout(flush, 0);
    };
    const onMessage = (event: MessageEvent) => {
      const op = readBridgeMessage(event, frame.current?.contentWindow ?? null);
      if (!op) return;
      const next = applyBridgeOp(state.current, op);
      if (!next) return;
      state.current = next;
      onOpRef.current?.(op, next);
      queue.push(op);
      if (!timer) timer = setTimeout(flush, 400);
    };
    window.addEventListener("message", onMessage);
    setArmed(true);
    return () => { window.removeEventListener("message", onMessage); if (timer) clearTimeout(timer); flush(); };
  }, [srcdoc, artifactId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!armed) return null;
  return <iframe ref={frame} className={className} title={title} sandbox={MINIAPP_SANDBOX} srcDoc={srcdoc} referrerPolicy="no-referrer" data-miniapp-frame="" />;
}
