"use client";

import { NoticeFrame, openNoticeDialog } from "../../../components/notice-frame";
import { TalkPill } from "../../../components/talk-pill";
import theme from "../../../components/workspace-theme.module.css";
import { NOTICE_TABLE_KEYS, elapsedText, renderNotice, type NoticeVars } from "../../../lib/notice/table";
import { TalkFrame } from "../../plan/talk/TalkFrame";
import styles from "../../plan/talk/talk.module.css";

/* 가짜 칸 값 — 제목 · 걸음은 일부러 길게(375px 에서 넘치지 않는지 본다). 표에 없는 열쇠 · 모르는 일 종류도 하나씩 */
const LONG: NoticeVars = { title: "강남구 상가 임대차 계약서 초안을 세 군데 부동산 사이트에서 비교해 정리하기", step: "세 번째 사이트에서 보증금과 월세, 관리비를 표로 옮기는 중", elapsed: elapsedText(754_000), site: "example-realty.test" };
const KEYS = [...NOTICE_TABLE_KEYS, "no_such_key"];

export default function NoticeFramesFixture() {
  return <div className={`plan-ui ${theme.theme}`} data-workspace-theme="light" data-notice-frames-preview><style>{"body:has([data-notice-frames-preview]) .support-chat-widget { display: none; }"}</style><TalkFrame title="알림 틀 확인" state="thread">
    <div className={styles.stage}><div className={styles.room}><div className={styles.thread} data-talk-thread>
      <div className={styles.lines}>
        {KEYS.map((key) => {
          const notice = renderNotice(key, LONG), hidden = renderNotice(key, LONG, { hidden: true }), bare = renderNotice(key);
          return <div key={key} className={styles.turn} data-notice-fixture={key}>
            {notice.frame === "dialog"
              ? <TalkPill onClick={() => void openNoticeDialog(notice)} data-notice-open={key} data-notice-buttons={String(notice.buttons.length)}>{key}</TalkPill>
              : <><NoticeFrame notice={notice} /><NoticeFrame notice={hidden} /><NoticeFrame notice={bare} /></>}
          </div>;
        })}
      </div>
    </div></div></div>
  </TalkFrame></div>;
}
