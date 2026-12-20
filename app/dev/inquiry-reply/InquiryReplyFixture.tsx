"use client";

import { useState } from "react";
import { ConsentList } from "../../../components/consent-list";
import { InquiryReply } from "../../../components/inquiry-reply";
import { PublicReplyNoticeBlock } from "../../../components/public-landing-ai-reply";
import { REPLY_FIXTURE_BUSINESS, REPLY_FIXTURE_PRIVACY, REPLY_SCENES } from "../../../lib/cs-reply/fixture";
import styles from "../../plan/inquiries/page.module.css";
import theme from "../../../components/workspace-theme.module.css";

/*
 * 장면 — 문의 상세 격자(.thread) 안의 손님 글 + 초안 칸 · 공개 문의 양식(.public-lead-section form) 안의 안내 칸 두 근거.
 * 양식 장면은 실제 문의 양식(components/public-landing-client.tsx)처럼 개인정보 동의 줄(공용 ConsentList) 바로 아래에 안내 칸을 둔다 — 화면 규칙이 두 동그라미를 견준다
 */
export default function InquiryReplyFixture() {
  const [refused, setRefused] = useState({ notice: false, consent: true });
  const [privacy, setPrivacy] = useState({ notice: false, consent: false });
  // 사장님 쪽 장면은 실제 문의 상세(/plan 레이아웃)처럼 작업 화면 테마 틀 안에 둔다 — 캡처가 <html data-app-theme> · data-workspace-theme 을 바꾸면 어두운 화면이 된다(대조 7차: 어두운 캡처가 밝은 것과 같았다)
  //   공개 문의 양식 장면은 손님 홈페이지 쪽이라 틀 밖에 둔다
  return <main data-inquiry-reply-fixture="">
    <div className={`plan-ui ${theme.theme}`} data-workspace-theme="light">
      {REPLY_SCENES.map((scene) => <section key={scene.id} className={styles.thread} data-reply-fixture={scene.id}>
        <div className={styles.messages}><div className={styles.bubble}>{scene.lead.message}</div></div>
        <InquiryReply projectId={null} lead={scene.lead} businessName={REPLY_FIXTURE_BUSINESS} fixture={scene.state} />
      </section>)}
    </div>
    {(["notice", "consent"] as const).map((basis) => <section key={basis} className="public-lead-section" data-reply-fixture={`visitor-${basis}`}>
      <form onSubmit={(event) => event.preventDefault()}>
        <ConsentList className="public-consent-list" allLabel={REPLY_FIXTURE_PRIVACY.allLabel} items={[{ key: "privacy", label: REPLY_FIXTURE_PRIVACY.label }]} values={{ privacy: privacy[basis] }} onChange={(next) => setPrivacy((current) => ({ ...current, [basis]: Boolean(next.privacy) }))} />
        <PublicReplyNoticeBlock basis={basis} refused={refused[basis]} onChange={(next) => setRefused((current) => ({ ...current, [basis]: next }))} />
      </form>
    </section>)}
  </main>;
}
