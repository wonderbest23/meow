"use client";

import { TalkTalkConnect } from "../../../components/talktalk-connect";
import { TalkThread } from "../../../components/talktalk-thread";
import { TALK_CONNECT_SCENES, TALK_THREAD_SCENES } from "../../../lib/cs-talktalk/fixture";
import styles from "../../plan/inquiries/page.module.css";

/*
 * 장면 — 문의 상세 격자(.thread) 안의 톡톡 대화 칸(상태마다) · 편집기 문의 칸 폭의 연결 칸(상태마다). 길을 부르지 않는다(fixture).
 */
export default function TalkTalkFixture() {
  return <main data-talktalk-fixture="">
    {TALK_THREAD_SCENES.map((scene) => <section key={scene.id} className={styles.thread} data-talk-fixture={scene.id}>
      <TalkThread projectId="fixture-project" threadId={scene.view.thread.id} keyHref="#hk-leads" fixture={scene.view} />
    </section>)}
    {TALK_CONNECT_SCENES.map((scene) => <section key={scene.id} style={{ padding: "0 16px" }} data-talk-fixture={scene.id}>
      <TalkTalkConnect projectId={null} fixture={scene.state} />
    </section>)}
  </main>;
}
