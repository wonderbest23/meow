"use client";

import { useState } from "react";
import { ConsentList } from "../../../components/consent-list";
import { InquiryReply } from "../../../components/inquiry-reply";
import { PublicReplyNoticeBlock } from "../../../components/public-landing-ai-reply";
import { REPLY_FIXTURE_BUSINESS, REPLY_FIXTURE_PRIVACY, REPLY_SCENES } from "../../../lib/cs-reply/fixture";
import styles from "../../plan/inquiries/page.module.css";

/*
 * 장면 — 문의 상세 격자(.thread) 안의 손님 글 + 초안 칸 · 공개 문의 양식(.public-lead-section form) 안의 안내 칸 두 근거.
 * 양식 장면은 실제 문의 양식(components/public-landing-client.tsx)처럼 개인정보 동의 줄(공용 ConsentList) 바로 아래에 안내 칸을 둔다 — 화면 규칙이 두 동그라미를 견준다
 */
export default function InquiryReplyFixture() {
  const [refused, setRefused] = useState({ notice: false, consent: true });
  const [privacy, setPrivacy] = useState({ notice: false, consent: false });
  return <main data-inquiry-reply-fixture="">
    {REPLY_SCENES.map((scene) => <section key={scene.id} className={styles.thread} data-reply-fixture={scene.id}>
      <div className={styles.messages}><div className={styles.bubble}>{scene.lead.message}</div></div>
      <InquiryReply projectId={null} lead={scene.lead} businessName={REPLY_FIXTURE_BUSINESS} fixture={scene.state} />
    </section>)}
    {(["notice", "consent"] as const).map((basis) => <section key={basis} className="public-lead-section" data-reply-fixture={`visitor-${basis}`}>
      <form onSubmit={(event) => event.preventDefault()}>
        <ConsentList className="public-consent-list" allLabel={REPLY_FIXTURE_PRIVACY.allLabel} items={[{ key: "privacy", label: REPLY_FIXTURE_PRIVACY.label }]} values={{ privacy: privacy[basis] }} onChange={(next) => setPrivacy((current) => ({ ...current, [basis]: Boolean(next.privacy) }))} />
        <PublicReplyNoticeBlock basis={basis} refused={refused[basis]} onChange={(next) => setRefused((current) => ({ ...current, [basis]: next }))} />
      </form>
    </section>)}
  </main>;
}
