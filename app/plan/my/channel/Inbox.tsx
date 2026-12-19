"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronRight, Inbox as InboxIcon } from "lucide-react";
import { KIND_KEYS, PLACES, REPLY_KINDS, type ReplyKind } from "../../../../lib/channel/places";
import type { translator } from "../../../../lib/i18n";
import { EmptyState } from "../../BusinessEmptyState";
import { useInquiries } from "../../inquiries/use-inquiries";
import styles from "./channel.module.css";

/*
 * 응대 — 손님 말이 어디로 들어오든 한 목록. 답 모양은 여섯 가지(1:1 문의 · 댓글 · 리뷰 · 예약 · 문의 글 · 전화 문자)로 걸러 본다.
 * 지금 실제로 모이는 것은 내 홈페이지 문의뿐이다(app/plan/inquiries 와 같은 자료). 나머지 곳은 '준비 중'이라고만 말한다 —
 * 받지 않는 말을 받는다고, 답하지 않는 것을 답한다고 말하지 않는다(규칙 시험 scripts/rule-channel-places.test.ts).
 */
type Say = ReturnType<typeof translator>;
const INQUIRIES_HREF = "/plan/inquiries";

export function Inbox({ say }: { say: Say }) {
  const { items, error } = useInquiries();
  const [kind, setKind] = useState<ReplyKind | "all">("all");
  // 지금 들어오는 줄 — 홈페이지 문의(문의 글)
  const rows = (items ?? []).map((item) => ({ id: item.lead.id, kind: "form" as ReplyKind, who: item.lead.name, line: item.lead.message, open: item.lead.handledAt === null }));
  const shown = rows.filter((row) => kind === "all" || row.kind === kind);
  // 지금 받는 곳이 먼저
  const places = PLACES.filter((place) => place.inbox.some((item) => kind === "all" || item.kind === kind)).sort((a, b) => Number(b.ready.inbox) - Number(a.ready.inbox));
  const siteName = PLACES.find((place) => place.id === "site")?.name ?? "";
  return <div className={styles.list} data-channel-inbox="">
    <div className={styles.chips} role="group" aria-label={say("channel.inbox.filter")}>
      <button type="button" className={styles.chip} aria-pressed={kind === "all"} onClick={() => setKind("all")}>{say("channel.inbox.all")}</button>
      {REPLY_KINDS.map((item) => <button key={item.id} type="button" className={styles.chip} aria-pressed={kind === item.id} onClick={() => setKind(item.id)} data-inbox-kind={item.id}>{say(KIND_KEYS[item.id])}</button>)}
    </div>
    {/* 못 읽은 것을 '받은 말이 없다'로 바꾸지 않는다 */}
    {error ? <p className={styles.note} role="status" data-inbox-failed="">{say("channel.inbox.failed")}</p>
      : items === null ? <div className={styles.wait} aria-hidden="true" />
      : shown.length === 0 ? <EmptyState icon={InboxIcon} title={say("channel.inbox.empty.title")} description={say("channel.inbox.empty.line")} />
        : <ul className={styles.rows} data-inbox-rows="">
          {shown.map((row) => <li key={row.id}>
            <Link href={INQUIRIES_HREF} className={`${styles.row} ${styles.rowPlain}`} data-inbox-row={row.kind}>
              <span className={styles.rowText}>
                <span className={styles.rowTop}><span className={styles.kind} data-on={row.open}>{say(row.open ? "channel.inbox.todo" : "channel.inbox.done")}</span><b className={styles.rowTitle}>{row.who.trim() || siteName}</b></span>
                <span className={styles.rowLine}>{siteName} · {say(KIND_KEYS[row.kind])}{row.line ? ` · ${[...row.line].slice(0, 40).join("")}` : ""}</span>
              </span>
              <ChevronRight className={styles.chev} size={18} aria-hidden="true" />
            </Link>
          </li>)}
        </ul>}
    <section className={styles.field} data-inbox-places="">
      <span className={styles.fieldLabel}>{say("channel.inbox.places")}</span>
      <ul className={styles.places}>
        {places.map((place) => <li key={place.id} className={styles.place} data-inbox-place={place.id}>
          <span className={styles.placeTop}><b className={styles.placeName}>{place.name}</b><span className={styles.kind} data-on={place.ready.inbox}>{say(place.ready.inbox ? "channel.inbox.on" : "channel.inbox.soon")}</span></span>
          <span className={styles.placeLine}>{[...new Set(place.inbox.map((item) => item.kind))].map((id) => say(KIND_KEYS[id])).join(" · ")}</span>
        </li>)}
      </ul>
      <span className={styles.fieldNote}>{say("channel.inbox.note")}</span>
    </section>
  </div>;
}
