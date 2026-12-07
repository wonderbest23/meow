"use client";

import { useEffect, useState } from "react";
import { AgentChoiceCard } from "../../../components/agent-choice-card";
import { enableWebPush, markPushAsked, pushAskDue } from "../../../lib/push/web-client";
import { appPushAskDue, enableAppPush, markAppPushAsked } from "../../../lib/native-push";
import { PushAskScreen } from "./PushAskScreen";
import styles from "./talk.module.css";

/*
 * 브라우저 알림 켜기 질문 — 일이 끝난 뒤(끝난 일 카드 아래) 한 번만. 언제 뜨는지는 한 표 lib/push/ask-moment.ts(일이 도는 중 · 키보드 · 기다리는 카드 · 답 만드는 중이면 안 뜬다).
 *   2026-12-06 운영: 예전에는 처음 일을 맡긴 직후(명세 06 의 6-1) 도는 일 옆에서 떠 키보드 · 진행 화면을 덮었다 — scripts/push-ask-moment.test.ts
 * 모양은 실측 선택지 카드(명세 10 의 4-2) 그대로 — 새 모양 없음. 질문 글은 명세 06 의 문장, 보기 둘.
 * 서버가 꺼 두었거나(WEB_PUSH_ENABLED · 운영자) 브라우저가 지원하지 않거나 이미 물었으면 아무것도 그리지 않는다.
 * 앱(아이폰 · 안드로이드) 안에서는 알림 묻기 전 화면 한 장(PushAskScreen, 23 문서 C-11 틀) — '허용하기'를 누른 뒤에만 운영체제 권한 창(lib/native-push.ts).
 */
const QUESTION = "끝나거나 확인이 필요할 때 알려 드릴까요?";
const OPTIONS = [{ id: "yes", label: "알려 주세요" }, { id: "no", label: "괜찮아요" }];
let claimed = false;

export function TalkPushAsk() {
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [app, setApp] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => {
    // 한 화면에 질문 카드는 하나만
    if (claimed) return;
    claimed = true;
    let alive = true;
    if (appPushAskDue()) { setApp(true); return () => { alive = false; }; }
    void pushAskDue().then((key) => { if (alive) setPublicKey(key); }).catch(() => undefined);
    return () => { alive = false; };
  }, []);
  if ((!publicKey && !app) || done) return null;
  if (app) return <PushAskScreen onAllow={enableAppPush} onLater={() => { markAppPushAsked(); setDone(true); }} />;
  return <div className={styles.run} data-talk-card="push-ask">
    <AgentChoiceCard view={{ question: QUESTION, options: OPTIONS }}
      onChoose={async (optionId) => {
        if (optionId !== "yes") { markPushAsked(); return { ok: true }; }
        const result = await enableWebPush(publicKey!);
        return result.ok ? { ok: true } : { ok: false, why: result.why };
      }}
      onDone={() => setDone(true)} />
  </div>;
}
