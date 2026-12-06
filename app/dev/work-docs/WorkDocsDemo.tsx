"use client";

import { useEffect, useRef, useState } from "react";
import { keepTyping } from "../../../lib/client/keep-typing";
import { ArrowUp } from "lucide-react";
import { WorkChecklistCard } from "../../../components/work-checklist-card";
import { boardCard, memoryWorkStore, type WorkCard } from "../../../lib/work/checklist";
import { DEMO_ANSWER, DEMO_BUSINESS, DEMO_CASES, demoAi, demoAnswers } from "../../../lib/work/demo";
import { bundleDocuments, prepareDocuments, type WorkDeps } from "../../../lib/work/tool";
import { TalkFrame } from "../../plan/talk/TalkFrame";
import styles from "../../plan/talk/talk.module.css";

/*
 * 시연: 받은 글 → 목록(가짜 AI + 원문 대조) → 만들 수 있는 것 만들기 → 상황판 카드 → 묶음(zip + 안내 글).
 * 화면 틀 · 말풍선 · 입력창은 자율 채팅의 것을 그대로 쓴다(TalkFrame · talk.module.css). 전부 이 브라우저 안에서 돈다 — 저장은 메모리.
 */
type Line = { id: string; role: "user" | "assistant"; text: string; card?: WorkCard; bundle?: { url: string; filename: string; files: number } };

export default function WorkDocsDemo() {
  const [lines, setLines] = useState<Line[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const deps = useRef<WorkDeps | null>(null);
  const said = useRef<string[]>([]);
  const thread = useRef<HTMLDivElement | null>(null);
  const urls = useRef<string[]>([]);
  if (!deps.current) { let serial = 0; deps.current = { ai: demoAi(), store: memoryWorkStore(), now: () => new Date(), today: () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date()), newId: () => `demo-${++serial}` }; }
  useEffect(() => { const node = thread.current; if (node) node.scrollTop = node.scrollHeight; }, [lines]);
  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), []);
  const add = (line: Omit<Line, "id">) => setLines((now) => [...now, { ...line, id: `line-${now.length + 1}` }]);
  const board = [...lines].reverse().find((line) => line.card)?.card ?? null;

  async function send(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    setBusy(true); setDraft(""); said.current.push(message);
    add({ role: "user", text: message });
    // 진행 중인 상황판이 있고 손님이 빈칸 값을 말하면 그 값으로 만든다(가짜 AI 가 값을 골라 넘긴다). 아니면 새 요청 글로 읽는다
    const given = board ? demoAnswers(board, message) : null;
    const out = board && given && (given.answers.length || given.tables.length)
      ? await prepareDocuments(deps.current!, { ownerHash: "demo", board: board.boardId, business: DEMO_BUSINESS, said: said.current, ...given })
      : await prepareDocuments(deps.current!, { ownerHash: "demo", uploads: [{ kind: "text", text: message }], business: DEMO_BUSINESS });
    add(out.ok ? { role: "assistant", text: out.say, card: out.card } : { role: "assistant", text: out.say || "올려 주신 글에서 준비할 서류를 찾지 못했어요." });
    setBusy(false);
  }

  async function bundle(boardId: string) {
    if (busy) return;
    setBusy(true);
    const out = await bundleDocuments(deps.current!, { ownerHash: "demo", board: boardId });
    if (out.ok) {
      const url = URL.createObjectURL(new Blob([out.bundle.zip as BlobPart], { type: "application/zip" }));
      urls.current.push(url);
      add({ role: "assistant", text: `${out.say} 세무사에게는 직접 보내 주세요. 아래 글을 함께 붙이면 돼요.\n\n${out.bundle.message.text}`, bundle: { url, filename: out.bundle.filename, files: out.bundle.files.length } });
    } else add({ role: "assistant", text: out.say || "지금은 묶지 못했어요." });
    setBusy(false);
  }

  const empty = lines.length === 0;
  const lastCardLine = [...lines].reverse().find((line) => line.card)?.id;
  const canAnswer = board?.rows.some((row) => row.blanks.includes("표 내용")) && !busy;
  return <TalkFrame title="서류 준비 시연 · 가짜 자료" state={empty ? "empty" : "thread"}>
    <div className={styles.stage}>
      <div className={styles.room}>
        {empty ? <div className={styles.empty}>
          <h1>세무사에게 받은 글을 붙여 넣어 보세요. 아래는 시험용 가짜 글이에요.</h1>
          <div className={styles.starters} data-talk-starters>{DEMO_CASES.map((item) => <button key={item.id} type="button" className={styles.starter} data-demo-case={item.id} onClick={() => send(item.message)}>{item.title}</button>)}</div>
        </div> : <div className={styles.thread} ref={thread} data-talk-thread>
          <div className={styles.lines} aria-live="polite">
            {lines.map((line) => line.role === "user"
              ? <p key={line.id} className={styles.me} data-talk-message="user">{line.text}</p>
              : <div key={line.id} className={styles.turn} data-talk-message="assistant">
                  <p className={styles.ai}>{line.text}</p>
                  {/* 카드마다 단추 하나 — 살아 있는(마지막) 상황판만 [묶음 받기], 묶음 줄은 [받기] */}
                  {line.card && <WorkChecklistCard card={line.card} busy={busy} action={line.id === lastCardLine && line.card.ready > 0 ? { label: "묶음 만들기 →", onClick: () => bundle(line.card!.boardId) } : null} />}
                  {line.bundle && <WorkChecklistCard card={{ ...boardCard({ id: line.bundle.filename, rows: [], unread: [], transcribed: false, revision: 1, updatedAt: "" }), title: line.bundle.filename, line: `파일 ${line.bundle.files}개와 안내 글` }} action={{ label: "받기 →", href: line.bundle.url, download: line.bundle.filename }} />}
                </div>)}
            {canAnswer && <div className={styles.chips} data-talk-choices><button type="button" className={styles.chip} onClick={() => send(DEMO_ANSWER)}>{DEMO_ANSWER}</button></div>}
          </div>
        </div>}
      </div>
      <div className={styles.dock}>
        <form className={styles.composer} data-talk-composer onMouseDown={keepTyping} onSubmit={(event) => { event.preventDefault(); send(draft); }}>
          <textarea value={draft} rows={1} aria-label="메시지" placeholder="세무사에게 받은 글을 붙여 넣어 보세요" onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(draft); } }} />
          <div className={styles.bar}><button type="submit" className={styles.send} aria-label="보내기" data-on={draft.trim() ? "" : undefined}><ArrowUp aria-hidden="true" /></button></div>
        </form>
      </div>
    </div>
  </TalkFrame>;
}
