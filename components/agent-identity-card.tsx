"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { FieldError, FieldLabel, TextField } from "./app-field";
import styles from "./agent-identity-card.module.css";
import { TalkPill } from "./talk-pill";

/*
 * 본인확인 정보 입력 카드 — 채팅 안 작은 양식. 간편인증에 쓰는 이름 · 생년월일 · 휴대폰 번호를 한 번만 받는다(lib/agent/identity.ts).
 *   값이 가는 곳은 /api/agent/identity 하나 — 거기서 곧바로 작업 서버의 봉인 금고로 간다. 대화(AI) · 대화 기록 · 이 기기의 저장소 · 분석에는 가지 않는다.
 *   입력칸은 상태(state)에 값을 두지 않는다(비제어 입력) — 보내고 나면 칸을 비운다. 돌아오는 답은 '받았다'뿐이다.
 *   한 상태에 한 줄 + 단추 하나: [맡기고 시작하기] — 대화 안 단추라 참고 앱에서 잰 부품(components/talk-pill 검정 알약 42 가로 꽉). 지우기는 채팅에 "본인 정보 지워 줘"(도구 forget_identity) 또는 DELETE /api/agent/identity.
 * 규칙 시험: scripts/agent-identity.test.ts (값이 새지 않는다) · scripts/talk-screen.test.ts (화면)
 */
export const IDENTITY_SAID = "본인 정보를 맡겼어요";

/**
 * 입력 카드를 보일지 — ask: 아직 맡기지 않았고 지금 맡을 수 있다(카드를 보인다) · go: 이미 맡겼거나, 맡을 수 없거나(금고 꺼짐), 모른다(오류) → 묻지 않고 시작한다.
 * 돌아오는 것은 받았는지 · 맡을 수 있는지뿐이다(값은 오지 않는다).
 */
export async function agentIdentityAsk(): Promise<"ask" | "go"> {
  try {
    const res = await fetch("/api/agent/identity", { cache: "no-store" });
    if (!res.ok) return "go";
    const body = await res.json() as { saved?: unknown; available?: unknown };
    return body.saved !== true && body.available === true ? "ask" : "go";
  } catch { return "go"; }
}

type Field = "name" | "birth" | "phone";
/** onSaved: 금고에 맡겼다 · onSkip: 지금은 맡아 둘 수 없다(작업 서버의 금고가 꺼짐) — 부르는 쪽이 지금 방식(화면에서 직접 인증)으로 시작한다 */
export function AgentIdentityCard({ app, onSaved, onSkip }: { app: string; onSaved(): void; onSkip(): void }) {
  const id = useId();
  const form = useRef<HTMLFormElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: Field; message: string } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const identity = { name: String(data.get("name") ?? ""), birth: String(data.get("birth") ?? ""), phone: String(data.get("phone") ?? "") };
    setBusy(true); setError(null);
    try {
      const res = await fetch("/api/agent/identity", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ identity }) });
      const body = await res.json().catch(() => null) as { saved?: boolean; error?: { code?: string; message?: string; field?: Field } } | null;
      if (res.ok && body?.saved) { form.current?.reset(); onSaved(); return; }
      if (body?.error?.code === "AGENT_IDENTITY_OFF" || res.status === 401 || res.status === 403) { form.current?.reset(); onSkip(); return; }
      setError({ field: body?.error?.field, message: body?.error?.message || "지금은 맡기지 못했어요. 잠시 후 다시 눌러 주세요." });
    } catch { setError({ message: "지금은 맡기지 못했어요. 잠시 후 다시 눌러 주세요." }); }
    setBusy(false);
  }

  const bad = (field: Field) => (error?.field === field ? { "aria-invalid": true, "aria-describedby": `${id}-error` } : {});
  return <form ref={form} className={styles.card} onSubmit={(event) => void submit(event)} autoComplete="off" data-agent-identity-card noValidate>
    <strong>본인확인 정보</strong>
    <p className={styles.line}>한 번만 넣으면 돼요. 암호로 잠가 두고 {app} 인증을 요청할 때만 써요.</p>
    <div className={styles.fields}>
      <FieldLabel htmlFor={`${id}-name`}>이름<TextField id={`${id}-name`} name="name" type="text" maxLength={30} placeholder="홍길동" autoComplete="off" enterKeyHint="next" {...bad("name")} /></FieldLabel>
      <FieldLabel htmlFor={`${id}-birth`}>생년월일 8자리<TextField id={`${id}-birth`} name="birth" type="text" inputMode="numeric" maxLength={10} placeholder="19900101" autoComplete="off" enterKeyHint="next" {...bad("birth")} /></FieldLabel>
      <FieldLabel htmlFor={`${id}-phone`}>휴대폰 번호<TextField id={`${id}-phone`} name="phone" type="text" inputMode="numeric" maxLength={13} placeholder="01012345678" autoComplete="off" enterKeyHint="done" {...bad("phone")} /></FieldLabel>
    </div>
    {error && <FieldError id={`${id}-error`} role="alert">{error.message}</FieldError>}
    <TalkPill type="submit" loading={busy} data-agent-identity-save="">맡기고 시작하기</TalkPill>
    <small className={styles.note}>인증에 필요한 동의도 대신 눌러요. AI 는 이 값을 보지 못해요.</small>
  </form>;
}
