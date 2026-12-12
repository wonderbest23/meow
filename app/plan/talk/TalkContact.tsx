"use client";

import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import approval from "../../../components/agent-approval-card.module.css";
import type { AgentApproved, AgentRunLine } from "../../../components/agent-run-card";
import { CardTitle } from "../../../components/card-tag";
import { KeyValue } from "../../../components/talk-key-value";
import { CARD_STATUS } from "../../../lib/talk/card-text";
import { CONTACT_TEXT, contactHref, contactRow, devicePlatform, type ContactMethod, type ContactMethodId, type ContactPlatform } from "../../../lib/talk/contact";
import { contactCallCard, type ContactPatch } from "../../../lib/talk/contact-card";
import { keyPairs } from "../../../lib/talk/key-values";
import type { TalkContactCard } from "../../../lib/talk/protocol";
import { TalkCallCard, type CallSave } from "./TalkCall";
import own from "./contact-card.module.css";
import styles from "./talk.module.css";

/*
 * 연락 방법 카드(도구 contact_counterpart — lib/talk/contact-tool.ts). 글 · 방법 이름 · 단추 글은 모두 표(data/talk/contact-methods.json · data/talk/card-text.json)에서.
 *   고르기     방법이 둘 이상이면 한 카드: 제목 · 상대 · 물을 것 + 방법 줄(이름 · 값 · ›). 줄을 누르면 그 방법의 확인 단계
 *   확인 단계  상대 · 받는 곳 · (메일 제목) · 보낼 글(전화는 물을 것) + 단추 하나 — 손님 휴대폰의 그 앱을 연다(문자 · 메일은 글을 채워서, 인스타는 글을 복사해 두고 그 계정 대화 화면).
 *              방법이 여럿이었으면 왼쪽에 [다른 방법](고르기로 되돌아감). 표: 보내기 전 · 걸기 전 → 연 뒤 '열어 둠'
 *   AI 전화    통화표가 있는 카드에서 전화를 고르면 그 자리가 예전 전화 카드(승인 카드 [취소] [걸기] — Talk 가 카드를 바꿔 끼운다 · lib/talk/contact-card.ts patchContactCard)
 * 서버를 부르지 않는다 — 앱은 손님이 단추를 누를 때만 열린다(다른 앱을 묻지 않고 열지 않는다). 승인 카드 틀(components/agent-approval-card.module.css)에 방법 줄 · 단추만 이 파일의 CSS
 */
export type ContactSave = (cardId: string, patch: ContactPatch) => void;
const noop = () => undefined;

export function TalkContact({ card, onSave, onCall = noop, onApproved = noop, onLine = noop }: { card: TalkContactCard; onSave?: ContactSave; onCall?: CallSave; onApproved?(card: AgentApproved): void; onLine?(line: AgentRunLine): void }) {
  // 기록이 없을 때(견본 화면)도 눌러 볼 수 있게 이 화면 안 상태를 먼저 본다
  const [pick, setPick] = useState<ContactMethodId | null | undefined>(undefined);
  const [openedHere, setOpenedHere] = useState<ContactMethodId[]>([]);
  const [platform, setPlatform] = useState<ContactPlatform>(null);
  useEffect(() => { setPlatform(devicePlatform()); }, []);

  const only = card.methods.length === 1 ? card.methods[0]!.id : undefined;
  const picked = only ?? (pick === undefined ? card.picked : pick ?? undefined);
  const choose = (id: ContactMethodId | null) => { setPick(id); onSave?.(card.id, { picked: id }); };

  // AI 대신 걸기 — 예전 전화 카드 그대로(기록이 있으면 Talk 가 이미 바꿔 끼웠다)
  const callCard = picked === "call" ? contactCallCard(card) : null;
  if (callCard) return <TalkCallCard card={callCard} onCall={onCall} onApproved={onApproved} onLine={onLine} />;

  const pairs = (rows: { name: string; value: string; key?: string }[]) => {
    const keys = keyPairs("contact", rows.map((row) => row.name));
    return rows.map((row) => <div key={row.name}><dt>{row.name}</dt><dd {...(row.key ? { [row.key]: "" } : {})} className={row.key ? own.full : undefined}><KeyValue kind="contact" role="pair" on={keys.has(row.name)}>{row.value}</KeyValue></dd></div>);
  };

  const method = picked ? card.methods.find((one) => one.id === picked) : undefined;
  if (!method) {
    const lead = contactRow(card.methods[0]!.id);
    return <div className={styles.run} data-talk-card="contact" data-contact-state="pick">
      <section className={approval.card} aria-label={card.title}>
        <header className={approval.head}>
          {lead ? <span className={approval.emoji} aria-hidden="true">{lead.emoji}</span> : null}
          <strong className={approval.title} data-card-title=""><CardTitle title={card.title} /></strong>
        </header>
        <dl className={`${approval.pairs} ${own.pairs}`}>{pairs([{ name: CONTACT_TEXT.counterpart, value: card.counterpart }, { name: CONTACT_TEXT.ask, value: card.questions.join(" · ") }])}</dl>
        <ul className={own.ways}>
          {card.methods.map((one) => <li key={one.id}><MethodRow method={one} onPick={() => choose(one.id)} /></li>)}
        </ul>
      </section>
    </div>;
  }

  const row = contactRow(method.id)!;
  const opened = card.opened?.includes(method.id) || openedHere.includes(method.id);
  const href = contactHref(method, { message: card.message, subject: card.title }, platform);
  const isCall = method.id === "call";
  const tag = opened ? CARD_STATUS.contact.opened : isCall ? CARD_STATUS.contact.call : CARD_STATUS.contact.send;
  const shown = method.id === "instagram" ? `@${method.value}` : method.value;
  const rows = [
    { name: CONTACT_TEXT.counterpart, value: card.counterpart },
    { name: row.field, value: shown },
    ...(method.id === "email" ? [{ name: CONTACT_TEXT.subject, value: card.title }] : []),
    isCall ? { name: CONTACT_TEXT.ask, value: card.questions.join(" · ") } : { name: CONTACT_TEXT.message, value: card.message, key: "data-contact-message" },
  ];
  const open = () => {
    if (row.copies) void navigator.clipboard?.writeText(card.message).catch(noop);
    setOpenedHere((list) => (list.includes(method.id) ? list : [...list, method.id]));
    onSave?.(card.id, { opened: method.id });
  };
  const other = card.methods.length > 1;
  return <div className={styles.run} data-talk-card="contact" data-contact-state="confirm" data-contact-picked={method.id}>
    <section className={approval.card} aria-label={card.title}>
      <header className={approval.head}>
        <span className={approval.emoji} aria-hidden="true">{row.emoji}</span>
        <strong className={approval.title} data-card-title=""><CardTitle title={card.title} tag={tag} state={opened ? "opened" : "waiting"} /></strong>
      </header>
      <div className={approval.body}><dl className={approval.pairs}>{pairs(rows)}</dl></div>
      <div className={own.buttons} data-single={other ? undefined : ""}>
        {other ? <button type="button" className={own.other} data-contact-other="" onClick={() => choose(null)}>{CONTACT_TEXT.other}</button> : null}
        {href ? <a className={own.open} href={href} data-contact-open="" {...(row.copies ? { "data-contact-copy": "" } : {})} {...(/^https:/.test(href) ? { target: "_blank", rel: "noopener noreferrer" } : {})} onClick={open}>{row.verb}</a> : null}
      </div>
      {opened && row.copies ? <p className={own.fact} data-contact-copied="">{CONTACT_TEXT.copied}</p> : null}
    </section>
  </div>;
}

function MethodRow({ method, onPick }: { method: ContactMethod; onPick(): void }) {
  const row = contactRow(method.id)!;
  return <button type="button" className={own.way} data-contact-method={method.id} onClick={onPick}>
    <span className={own.label}>{row.label}</span>
    <span className={own.value} data-contact-value="">{method.id === "instagram" ? `@${method.value}` : method.value}</span>
    <ChevronRight className={own.chevron} size={18} aria-hidden="true" />
  </button>;
}
