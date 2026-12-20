"use client";

import { useState } from "react";
import { InquiryReply } from "../../../components/inquiry-reply";
import { PublicReplyNoticeBlock } from "../../../components/public-landing-ai-reply";
import { REPLY_FIXTURE_BUSINESS, REPLY_SCENES } from "../../../lib/cs-reply/fixture";
import styles from "../../plan/inquiries/page.module.css";

/* 장면 — 문의 상세 격자(.thread) 안의 손님 글 + 초안 칸 · 공개 문의 양식(.public-lead-section form) 안의 안내 칸 두 근거 */
export default function InquiryReplyFixture() {
  const [refused, setRefused] = useState({ notice: false, consent: true });
  return <main data-inquiry-reply-fixture="">
    {REPLY_SCENES.map((scene) => <section key={scene.id} className={styles.thread} data-reply-fixture={scene.id}>
      <div className={styles.messages}><div className={styles.bubble}>{scene.lead.message}</div></div>
      <InquiryReply projectId={null} lead={scene.lead} businessName={REPLY_FIXTURE_BUSINESS} fixture={scene.state} />
    </section>)}
    {(["notice", "consent"] as const).map((basis) => <section key={basis} className="public-lead-section" data-reply-fixture={`visitor-${basis}`}>
      <form onSubmit={(event) => event.preventDefault()}>
        <PublicReplyNoticeBlock basis={basis} refused={refused[basis]} onChange={(next) => setRefused((current) => ({ ...current, [basis]: next }))} />
      </form>
    </section>)}
  </main>;
}
