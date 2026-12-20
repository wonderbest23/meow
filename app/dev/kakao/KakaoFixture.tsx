"use client";

import { KakaoConnect } from "../../../components/kakao-connect";
import { KakaoThread } from "../../../components/kakao-thread";
import { KAKAO_CONNECT_SCENES, KAKAO_THREAD_SCENES } from "../../../lib/cs-kakao/fixture";
import styles from "../../plan/inquiries/page.module.css";

/*
 * 장면 — 문의 상세 격자(.thread) 안의 카카오 대화 칸(상태마다) · 편집기 문의 칸 폭의 연결 칸(상태마다). 길을 부르지 않는다(fixture).
 */
export default function KakaoFixture() {
  return <main data-kakao-fixture-page="">
    {KAKAO_THREAD_SCENES.map((scene) => <section key={scene.id} className={styles.thread} data-kakao-fixture={scene.id}>
      <KakaoThread projectId="fixture-project" threadId={scene.view.thread.id} keyHref="#hk-leads" fixture={scene.view} fixtureNote={scene.note} />
    </section>)}
    {KAKAO_CONNECT_SCENES.map((scene) => <section key={scene.id} style={{ padding: "0 16px" }} data-kakao-fixture={scene.id}>
      <KakaoConnect projectId={null} fixture={scene.state} />
    </section>)}
  </main>;
}
