"use client";

import { MessageCircle, Phone } from "lucide-react";
import { useEffect, useState } from "react";
import { addHomeWidget, homeWidgetAddable } from "../../../lib/native-push";
import styles from "./my.module.css";

/* 위젯 미리 보기 + 붙이기. 앱이 아니면(웹 · 옛 앱) 앱에서 쓸 수 있다는 한 줄만. 모양은 2차 시안(사장님 2026-12-17 남은 화면 맞추기 · 값 lib/look/sub-v2-rest-my.json): 테두리 대표 카드 · 파란 기운 미리 보기 · 파란 단추 */
export function HomeWidgetAdd() {
  const [mode, setMode] = useState<"ask" | "guide" | "web" | null>(null);
  const [line, setLine] = useState("");
  useEffect(() => { void homeWidgetAddable().then((value) => setMode(value ?? "web")); }, []);
  return <div className={`${styles.v2} ${styles.v2Card} ${styles.v2Widget}`} data-widget-add="">
    <div className={styles.widgetPreview} aria-hidden="true">
      <span className={styles.widgetFace}><img src="/today-startup-mark-2026-128.webp" width="43" height="43" alt="" /></span>
      <span className={styles.widgetName}>오늘창업</span>
      <span className={styles.widgetChat}><MessageCircle size={20} /></span>
      <span className={styles.widgetCall}><Phone size={18} /></span>
    </div>
    {mode === "ask" ? <button type="button" className={styles.v2Button} data-widget-ask="" onClick={async () => setLine((await addHomeWidget()) ? "" : "홈 화면을 길게 눌러 위젯에서 오늘창업을 골라 주세요.")}>홈 화면에 추가</button> : null}
    {mode === "guide" ? <ol className={styles.v2Steps} data-widget-guide="">
      <li>홈 화면 빈 곳을 길게 눌러요</li><li>왼쪽 위 + 를 눌러요</li><li>오늘창업을 찾아 위젯 추가를 눌러요</li>
    </ol> : null}
    {mode === "web" ? <p className={styles.v2Line}>휴대폰 앱에서 홈 화면에 붙일 수 있어요.</p> : null}
    {line ? <p className={styles.v2Line} role="status">{line}</p> : null}
  </div>;
}
