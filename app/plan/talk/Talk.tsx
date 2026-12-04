"use client";

import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowUp, X } from "lucide-react";
import { hydrateFromServer } from "../../../lib/plan-builder/plan-store";
import { TALK_LIMITS } from "../../../lib/talk/config";
import { takeExploreStart } from "../../../lib/talk/explore-start";
import { consentRefused } from "../../../lib/consent/ai-routes";
import { TALK_MESSAGES, type TalkCard, type TalkEvent, type TalkMessage } from "../../../lib/talk/protocol";
import type { TalkResume } from "../../../lib/talk/resume";
import { clearNewTalk, forgetTalk, readTalk, talkHistory, writeTalk } from "../../../lib/talk/storage";
import { AppButton } from "../../../components/app-button";
import { TalkCardView, type WorkPatch } from "./TalkCards";
import { TalkFrame } from "./TalkFrame";
import styles from "./talk.module.css";

/*
 * 자율 채팅 화면 — 하나의 대화 흐름(시안: 열린 대화 2026-12-03).
 *   입력창은 언제나 열려 있다: 답을 기다리는 동안에도 다음 말을 쓸 수 있고, 보내면 줄을 선다(차례대로 보낸다). 어떤 상태에서도 막거나 숨기지 않는다.
 *   AI 답은 글자가 흘러나온다. 질문은 말 한 줄 + 가벼운 보기 칩(누르면 그 말이 보내진다 · 무시하고 다른 말을 해도 된다). 막는 카드가 없다.
 *   카드(결과물 · 확인 · 작업)는 대화 사이에 낀다 — 제목 · 한 줄 · 단추 하나. 결과물은 아래에서 올라오는 시트로 열리고 입력창은 남는다.
 *   일 카드는 말 한마디로 시작한 서버 작업이다 — 시작 단추가 없고, 상태 한 줄이 바뀌다가 사람이 필요할 때만 승인 요청 카드가 된다(팝업 없음, components/agent-run-card.tsx 의 inline).
 *   지금 하는 일 한 줄: AI 가 답을 준비하는 동안 "생각하는 중" · "일 시작하는 중" 같은 한 줄이 바뀐다(쌓이지 않는다). 글 조각이 오거나 차례가 끝나면 지운다.
 *   시간 순서: 일 카드에서 손님에게 새 일이 생기면(승인 요청 · 끝) 그 카드는 그때까지의 말 아래로 내려온다 — 나중에 온 요청이 먼저 한 말 위에 놓이지 않는다.
 *   다시 들어오면: 지난 대화(이 기기) + "여기까지 했어요 / 다음은 ○○" 한 줄 + 단추 하나.
 * 생김새는 기존 채팅(/plan/studio)과 같다 — 화면 틀은 TalkFrame(기존 채팅과 같은 BusinessAppChrome · 머리줄), 기둥 폭 · 글자 · 말풍선 · 입력창 값은 talk.module.css 머리 주석의 표.
 * 대화 기록은 이 기기에 사업별로 둔다(lib/talk/storage.ts). 서버는 /api/talk 하나만 부른다. 화면 규칙 시험: scripts/talk-screen.test.ts · scripts/ui-rules.mjs 규칙 ④
 */
const STARTERS = ["동네 반찬가게를 하고 싶어요", "아직 정한 사업이 없어요", "이미 가게를 하고 있어요", "사업자등록부터 도와줘"];
const LAST_KEY = "oneulstart.talk.last";
const uid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `m${Date.now()}${Math.random().toString(16).slice(2)}`);
const lastPlan = () => { try { return window.localStorage.getItem(LAST_KEY); } catch { return null; } };
const rememberPlan = (planId: string | null) => { try { if (planId) window.localStorage.setItem(LAST_KEY, planId); else window.localStorage.removeItem(LAST_KEY); } catch { /* 없음 */ } };

export default function Talk() {
  return <Suspense fallback={<TalkFrame title="새 대화" state="loading" busy />}><Conversation /></Suspense>;
}

function Conversation() {
  const params = useSearchParams();
  const [planId, setPlanId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [hasPlan, setHasPlan] = useState(false);
  const [messages, setMessages] = useState<TalkMessage[]>([]);
  const [ready, setReady] = useState(false);
  const [waiting, setWaiting] = useState<string[]>([]);
  const [streaming, setStreaming] = useState<string | null>(null);
  /** 지금 하는 일 한 줄 — 쌓지 않는다. 글 조각이 오거나 차례가 끝나면 지운다 */
  const [activity, setActivity] = useState("");
  const [resume, setResume] = useState<TalkResume | null>(null);
  const [sheet, setSheet] = useState<{ title: string; href: string } | null>(null);
  const [draft, setDraft] = useState("");
  const all = useRef<TalkMessage[]>([]);
  const plan = useRef<string | null>(null);
  const queue = useRef<string[]>([]);
  const busy = useRef(false);
  const thread = useRef<HTMLDivElement | null>(null);
  const box = useRef<HTMLTextAreaElement | null>(null);
  const stick = useRef(true);
  /** 둘러보기 [시작]으로 받은 문장 — 처음 열 때 주소에서 꺼내 두고, 지난 대화를 확인한 뒤 한 번 보낸다 */
  const startSay = useRef<string | null>(null);

  const update = useCallback((change: (current: TalkMessage[]) => TalkMessage[]) => { all.current = change(all.current); setMessages(all.current); }, []);
  const patch = useCallback((id: string, change: (message: TalkMessage) => TalkMessage) => update((current) => current.map((message) => (message.id === id ? change(message) : message))), [update]);

  /*
   * 처음 열 때 — 주소의 사업(없으면 마지막으로 이야기한 사업)을 서버에 한 번 물어 이 계정의 사업인지 확인한 뒤, 이 기기에 적어 둔 지난 대화를 보인다.
   * 확인 전에는 지난 대화를 그리지 않는다(같은 기기를 쓰는 다른 계정의 대화가 잠깐이라도 보이지 않게). 없는 사업 · 남의 사업이면 그 기록을 지우고 새 대화로.
   */
  useEffect(() => {
    // 둘러보기 [시작](?task=<번호>) — 다른 주소 바꾸기보다 먼저 꺼내고 주소에서 지운다(새로 고침 · 뒤로 가기로 두 번 보내지 않게)
    const explored = takeExploreStart(window);
    if (explored) startSay.current = explored;
    const fresh = params.get("new") === "1";
    const wanted = params.get("planId") ?? (fresh ? null : lastPlan());
    if (fresh) clearNewTalk();
    if (!wanted) { all.current = readTalk(null); setMessages(all.current); setReady(true); return; }
    plan.current = wanted; setPlanId(wanted);
    if (params.get("planId") !== wanted) window.history.replaceState(null, "", `/plan/talk?planId=${encodeURIComponent(wanted)}`);
    let alive = true;
    const show = (body: { business?: { title: string; hasPlan: boolean } | null; resume?: TalkResume | null } | null) => {
      if (!alive) return;
      if (body && !body.business) {
        forgetTalk(wanted); rememberPlan(null);
        if (plan.current === wanted) { plan.current = null; setPlanId(null); window.history.replaceState(null, "", "/plan/talk"); all.current = [...readTalk(null), ...all.current]; setMessages(all.current); }
        setReady(true);
        return;
      }
      // 확인을 기다리는 동안 손님이 이미 보낸 말이 있으면 지난 대화 뒤에 잇는다
      const saved = readTalk(wanted);
      all.current = [...saved, ...all.current]; setMessages(all.current);
      if (body?.business) { setTitle(body.business.title); setHasPlan(body.business.hasPlan); rememberPlan(wanted); }
      if (saved.length && body?.resume && !busy.current && !queue.current.length) setResume(body.resume);
      setReady(true);
    };
    void fetch(`/api/talk?planId=${encodeURIComponent(wanted)}`, { cache: "no-store" }).then((res) => (res.ok ? res.json() : null)).then(show).catch(() => show(null));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /*
   * 이 기기의 사업 저장본(다른 /plan 화면이 쓰는 것)을 지금 계정 것으로 맞춰 둔다 — 읽기만 하고 올리지 않는다.
   * 안 해 두면 시트 안에서 기존 화면이 처음 열릴 때 '계정이 바뀌었다'는 신호가 와서 대화 화면이 통째로 새로 고쳐진다(2026-12-04 미리보기에서 확인).
   */
  useEffect(() => { void hydrateFromServer(false).catch(() => undefined); }, []);

  /* 이 기기에 적어 둔다 — 글자가 흘러나오는 동안에는 조금 모아서 */
  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => writeTalk(planId, messages), streaming ? 600 : 0);
    return () => window.clearTimeout(timer);
  }, [ready, planId, messages, streaming]);

  const adoptPlan = useCallback((nextId: string, nextTitle: string) => {
    if (plan.current !== nextId) { plan.current = nextId; setPlanId(nextId); clearNewTalk(); rememberPlan(nextId); window.history.replaceState(null, "", `/plan/talk?planId=${encodeURIComponent(nextId)}`); }
    setTitle(nextTitle);
  }, []);

  /* 줄 선 말을 차례대로 보낸다 — 한 번에 하나. 답은 그 말 바로 아래에 흘러나온다 */
  const pump = useCallback(async () => {
    if (busy.current) return;
    const id = queue.current.shift();
    if (!id) return;
    busy.current = true; setWaiting([...queue.current]);
    const index = all.current.findIndex((message) => message.id === id), said = all.current[index];
    const reply: TalkMessage = { id: uid(), role: "assistant", text: "", at: Date.now() };
    const history = talkHistory(all.current.slice(0, index)).slice(-TALK_LIMITS.historyTurns);
    // 바로 앞 AI 차례에 보인 보기 칩 — 서버가 같은 보기를 잇달아 내지 않게 함께 보낸다
    const shown = all.current.slice(0, index).filter((message) => message.role === "assistant").at(-1)?.choices;
    update((current) => [...current.slice(0, index + 1), reply, ...current.slice(index + 1)]);
    setStreaming(reply.id); setActivity("");
    // 지금 돌고 있는 서버 일 — 대기 중인 승인 요청에 손님이 말로 답할 수 있게 함께 보낸다
    const working = all.current.flatMap((message) => message.cards ?? []).filter((card) => card.kind === "work" && card.runId && !card.outcome).at(-1);
    const runId = working?.kind === "work" ? working.runId : undefined;
    const fail = (text: string) => patch(reply.id, (message) => ({ ...message, text: message.text ? `${message.text}\n\n${text}` : text, failed: !message.text && !message.cards?.length }));
    try {
      const res = await fetch("/api/talk", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...(plan.current ? { planId: plan.current } : {}), message: said.text, history, ...(shown?.length ? { shown } : {}), ...(runId ? { runId } : {}) }) });
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => null) as { error?: { code?: string; message?: string } } | null;
        if (consentRefused(body?.error?.code)) {
          // AI 동의를 하지 않아 보내지 않았다 — 쓴 말(둘러보기에서 넘어온 문장 포함)을 입력창으로 돌려놓는다(쓴 말 보존 규칙). 말풍선은 남기지 않는다
          update((current) => current.filter((message) => message.id !== said.id && message.id !== reply.id));
          setDraft((current) => (current.trim() ? `${current.replace(/\s+$/, "")}\n${said.text}` : said.text));
        } else fail(body?.error?.message || TALK_MESSAGES.failed);
      } else {
        const reader = res.body.getReader(), decoder = new TextDecoder();
        let buffer = "";
        const handle = (event: TalkEvent) => {
          if (event.type === "activity") setActivity(event.state === "thinking" || event.state === "tool" || event.state === "retrying" ? String(event.label ?? "").slice(0, 20) : "");
          else if (event.type === "text") { setActivity(""); patch(reply.id, (message) => ({ ...message, text: message.text + event.text })); }
          else if (event.type === "card") patch(reply.id, (message) => ({ ...message, cards: [...(message.cards ?? []), event.card] }));
          else if (event.type === "choices") patch(reply.id, (message) => ({ ...message, choices: event.options }));
          else if (event.type === "plan") adoptPlan(event.planId, event.title);
          else if (event.type === "error") fail(event.message);
        };
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) { if (!line.trim()) continue; try { handle(JSON.parse(line) as TalkEvent); } catch { /* 읽지 못한 줄은 건너뛴다 */ } }
        }
      }
    } catch { fail(TALK_MESSAGES.failed); }
    // 아무 말도 카드도 없이 끝났으면(드문 일) 빈 말풍선을 남기지 않는다
    update((current) => current.filter((message) => message.id !== reply.id || message.text.trim() || message.cards?.length));
    busy.current = false; setStreaming(null); setActivity("");
    void pump();
  }, [adoptPlan, patch, update]);

  const send = useCallback((text: string) => {
    const said = text.replace(/\s+$/g, "").trim().slice(0, TALK_LIMITS.message);
    if (!said) return;
    const message: TalkMessage = { id: uid(), role: "user", text: said, at: Date.now() };
    update((current) => [...current, message]);
    queue.current.push(message.id); setWaiting([...queue.current]);
    setResume(null); stick.current = true;
    void pump();
  }, [pump, update]);

  /* 둘러보기 [시작]으로 들어왔으면 — 지난 대화를 확인한 뒤(ready) 그 일의 문장을 손님 말로 한 번 보낸다 */
  useEffect(() => {
    if (!ready || !startSay.current) return;
    const say = startSay.current;
    startSay.current = null;
    send(say);
  }, [ready, send]);

  const submit = () => { if (!draft.trim()) return; send(draft); setDraft(""); box.current?.focus(); };
  const onKey = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    // PC 는 Enter 로 보내고 Shift+Enter 로 줄을 바꾼다. 휴대폰은 Enter 가 줄바꿈이다(보내기 단추로 보낸다)
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || window.matchMedia("(pointer: coarse)").matches) return;
    event.preventDefault(); submit();
  };

  /* 입력창 높이 — 쓴 만큼(다섯 줄까지) */
  useLayoutEffect(() => { const node = box.current; if (!node) return; node.style.height = "auto"; node.style.height = `${Math.min(node.scrollHeight, 128)}px`; }, [draft]);
  /* 새 말 · 흘러나오는 글을 따라 내려간다 — 손님이 위로 올려 읽는 중이면 그대로 둔다 */
  useEffect(() => { const node = thread.current; if (node && stick.current) node.scrollTop = node.scrollHeight; }, [messages, resume, streaming]);
  const onScroll = () => { const node = thread.current; if (node) stick.current = node.scrollHeight - node.scrollTop - node.clientHeight < 96; };
  useEffect(() => {
    if (!sheet) return;
    const onEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setSheet(null); };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [sheet]);

  /* 일 카드에 적어 둔다 — 시작한 작업 번호 · 손님에게 새 일이 생긴 때(at) · 끝난 결과. 새로 열어도 같은 작업 · 같은 자리 · 완료 카드로 남는다 */
  const saveWork = useCallback((cardId: string, change: WorkPatch) => update((current) => current.map((message) => (message.cards?.some((card) => card.id === cardId) ? { ...message, cards: message.cards.map((card) => (card.id === cardId && card.kind === "work" ? { ...card, ...change } : card)) } : message))), [update]);

  const empty = ready && !messages.length;
  const last = messages.at(-1);
  // 다시 들어와 이어 하기 줄이 보일 때는 그 단추 하나만(보기 칩은 이어 하면 다시 나온다)
  const chips = last && last.role === "assistant" && last.choices?.length && !streaming && !waiting.length && !resume ? last.choices : null;
  /** 일 카드가 여럿이면 마지막 것만 살아 있다(서버 작업 하나에 화면 하나) */
  const lastWork = messages.flatMap((message) => message.cards ?? []).filter((card) => card.kind === "work").at(-1)?.id;
  const isLive = (card: TalkCard) => card.kind !== "work" || card.id === lastWork;
  /*
   * 시간 순서 — 일 카드에서 손님에게 새 일이 생겼으면(at: 승인 요청 · 끝) 그 카드는 그때까지 나온 말 아래에 놓는다.
   * 카드를 낸 말보다 뒤에 손님이 한 말(예: "본인 정보를 맡겼어요")이 있고 요청이 그 뒤에 왔다면, 요청 카드는 그 말 아래다.
   */
  const moved = new Map<string, TalkCard[]>(), away = new Set<string>();
  messages.forEach((message, index) => { for (const card of message.cards ?? []) {
    if (card.kind !== "work" || !card.at) continue;
    let to = index;
    for (let next = index + 1; next < messages.length && messages[next].at <= card.at; next++) to = next;
    if (to !== index) { away.add(card.id); moved.set(messages[to].id, [...(moved.get(messages[to].id) ?? []), card]); }
  } });
  const cardView = (card: TalkCard) => <TalkCardView key={card.id} card={card} live={isLive(card)} hasPlan={hasPlan} onOpen={setSheet} onPlanReady={() => setHasPlan(true)} onWork={saveWork} onSay={send} />;
  const after = (message: TalkMessage) => { const cards = moved.get(message.id); return cards ? <div key={`${message.id}-moved`} className={styles.turn} data-talk-moved>{cards.map(cardView)}</div> : null; };

  return <TalkFrame title={title || "새 대화"} state={empty ? "empty" : "thread"} sheet={!!sheet}>
    <div className={styles.stage}>
      {/* 대화 칸 — 결과물 시트는 이 칸 안에서 열린다(휴대폰). 입력창은 칸 아래에 따로 있어 가려지지 않는다 */}
      <div className={styles.room}>
        {empty ? <div className={styles.empty}>
          <h1>어떤 사업을 하고 싶으세요? 대충 말해도 돼요.</h1>
          <div className={styles.starters} data-talk-starters>{STARTERS.map((text) => <button key={text} type="button" className={styles.starter} onClick={() => send(text)}>{text}</button>)}</div>
        </div> : <div className={styles.thread} ref={thread} onScroll={onScroll} data-talk-thread>
          <div className={styles.lines} aria-live="polite">
            {messages.flatMap((message) => [message.role === "user"
              ? <p key={message.id} className={styles.me} data-talk-message="user" data-queued={waiting.includes(message.id) ? "" : undefined}>{message.text}{waiting.includes(message.id) && <small>차례를 기다려요</small>}</p>
              : <div key={message.id} className={styles.turn} data-talk-message="assistant" data-failed={message.failed ? "" : undefined}>
                  {message.text ? <p className={styles.ai}>{message.text}</p> : null}
                  {(message.cards ?? []).filter((card) => !away.has(card.id)).map(cardView)}
                  {streaming === message.id && (activity || (!message.text && !message.cards?.length)) ? <p className={styles.dots} role="status" data-talk-activity={activity ? "" : undefined} aria-label={activity ? undefined : "답을 쓰고 있어요"}><i /><i /><i />{activity && <span>{activity}…</span>}</p> : null}
                </div>, after(message)])}
            {chips && <div className={styles.chips} data-talk-choices>{chips.map((text) => <button key={text} type="button" className={styles.chip} data-ghost={/모르겠/.test(text) ? "" : undefined} onClick={() => send(text)}>{text}</button>)}</div>}
            {resume && <div className={styles.resume} data-talk-resume>
              <p><span>여기까지 했어요</span>{resume.done}. 다음은 <b>{resume.next}</b>예요.</p>
              <AppButton variant="primary" size="small" onClick={() => send(resume.say)}>{resume.next} →</AppButton>
            </div>}
          </div>
        </div>}

        {/* 결과물 시트 — 아래에서 올라온다. 대화방을 떠나지 않고, 입력창은 그대로 남는다 */}
        {sheet && <>
          <button type="button" className={styles.scrim} aria-label="닫기" onClick={() => setSheet(null)} />
          <section className={styles.sheet} aria-label={sheet.title} data-talk-sheet>
            <header><strong>{sheet.title}</strong><button type="button" className={styles.close} onClick={() => setSheet(null)}><X size={18} aria-hidden="true" />닫기</button></header>
            <iframe src={sheet.href} title={sheet.title} />
          </section>
        </>}
      </div>

      {/* 입력창 — 어떤 상태에서도 열려 있다(막거나 숨기지 않는다). 답을 기다리는 동안 보낸 말은 줄을 선다 */}
      <div className={styles.dock}>
        <form className={styles.composer} data-talk-composer onSubmit={(event) => { event.preventDefault(); submit(); }}>
          <textarea ref={box} value={draft} rows={1} maxLength={TALK_LIMITS.message} aria-label="메시지" enterKeyHint="send"
            placeholder={empty ? "예: 동네 반찬가게를 하고 싶어요" : chips ? "답하거나, 궁금한 걸 물어보세요" : "무엇이든 물어보세요"}
            onChange={(event) => setDraft(event.target.value)} onKeyDown={onKey} />
          <div className={styles.bar}><button type="submit" className={styles.send} aria-label="보내기" data-on={draft.trim() ? "" : undefined}><ArrowUp aria-hidden="true" /></button></div>
        </form>
      </div>
    </div>
  </TalkFrame>;
}
