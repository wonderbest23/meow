import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { t, translator } from "../../../../../../lib/i18n";
import { requestLocale } from "../../../../../../lib/i18n/server";
import { talkMemoryServer } from "../../../../../../lib/talk/memory-server";
import { memoryParagraphs, memoryWhen } from "../../../../../../lib/talk/memory-view";
import { talkPageGate } from "../../../../../../lib/talk/server";
import { TalkLogin } from "../../../TalkLogin";
import { ScreenBackdrop } from "../../../../../../components/screen-backdrop";
import { profileHref } from "../../../../../../lib/talk/profile-view";
import { TALK_PARTNER } from "../../../talk-partner";
import { MemoryEdit } from "./MemoryEdit";
import styles from "../../profile.module.css";

export const metadata: Metadata = { title: t("ko", "profile.meta.memory", { name: TALK_PARTNER }) };
export const dynamic = "force-dynamic";
const PATH = /^[A-Za-z0-9_-]{8,64}$/;

/*
 * 기억 하나(에피소드 상세) — 참고 앱 실측(10 문서 12-2): 하위 화면(← 원) · 제목 22 굵게(두 줄) · 날짜 · 시각 15 회색 · 본문 17 문단들(`코드` 는 고정폭 회색 바탕).
 * 오른쪽 위 ✎(고치기) 원 44 — MemoryEdit.tsx(제목 · 본문 고치기 → PATCH · 지우기는 확인 창 뒤 DELETE /api/talk/memories/[path]).
 * 문: 프로필과 같다(자율 채팅 문 + 기억 스위치 + 볼 수 있는 계정 gate.sees — lib/talk/memory-server.ts). 남의 기억 · 없는 번호면 404.
 */
export default async function TalkMemoryPage({ params }: { params: Promise<{ path: string }> }) {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkLogin />; notFound(); }
  const memory = talkMemoryServer({ operator: gate.sees });
  const { path } = await params;
  if (!memory || !PATH.test(path)) notFound();
  const row = await memory.get(gate.identity.ownerHash, path);
  if (!row) notFound();
  const tr = translator((await requestLocale({ operator: gate.sees })).locale);
  return <main className={`${styles.page} ${styles.detail}`} data-talk-memory={row.path} data-screen-bg="white">
    <ScreenBackdrop />
    <Link href={profileHref("memory")} className={styles.back} aria-label={tr("profile.back.memory")} data-talk-profile-back=""><ArrowLeft size={24} strokeWidth={2} aria-hidden="true" /></Link>
    <MemoryEdit path={row.path} title={row.title} content={row.content} at={row.at} />
    <h1 className={styles.detailTitle} data-memory-detail-title="">{row.title}</h1>
    <p className={styles.detailDate} data-memory-detail-date=""><time dateTime={row.at}>{memoryWhen(row.at)}</time></p>
    <div className={styles.body} data-memory-detail-body="">
      {memoryParagraphs(row.content).map((parts, index) => <p key={index}>{parts.map((part, at) => part.code ? <code key={at}>{part.text}</code> : <span key={at}>{part.text}</span>)}</p>)}
    </div>
  </main>;
}
