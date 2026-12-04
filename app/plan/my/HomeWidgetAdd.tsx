"use client";

import { MessageCircle, Phone } from "lucide-react";
import { useEffect, useState } from "react";
import { addHomeWidget, homeWidgetAddable } from "../../../lib/native-push";
import styles from "./my.module.css";

/* 위젯 미리 보기 + 붙이기. 앱이 아니면(웹 · 옛 앱) 앱에서 쓸 수 있다는 한 줄만 */
export function HomeWidgetAdd() {
  const [mode, setMode] = useState<"ask" | "guide" | "web" | null>(null);
  const [line, setLine] = useState("");
  useEffect(() => { void homeWidgetAddable().then((value) => setMode(value ?? "web")); }, []);
  return <div className={styles.lockCard} data-widget-add="">
    <div className={styles.widgetPreview} aria-hidden="true">
      <span className={styles.widgetFace} />
      <span className={styles.widgetName}>오늘창업</span>
      <span className={styles.widgetChat}><MessageCircle size={20} /></span>
      <span className={styles.widgetCall}><Phone size={18} /></span>
    </div>
    {mode === "ask" ? <button type="button" className={styles.widgetButton} data-widget-ask="" onClick={async () => setLine((await addHomeWidget()) ? "" : "홈 화면을 길게 눌러 위젯에서 오늘창업을 골라 주세요.")}>홈 화면에 추가</button> : null}
    {mode === "guide" ? <ol className={styles.widgetSteps} data-widget-guide="">
      <li>홈 화면 빈 곳을 길게 눌러요</li><li>왼쪽 위 + 를 눌러요</li><li>오늘창업을 찾아 위젯 추가를 눌러요</li>
    </ol> : null}
    {mode === "web" ? <p className={styles.lockLine}>휴대폰 앱에서 홈 화면에 붙일 수 있어요.</p> : null}
    {line ? <p className={styles.lockLine} role="status">{line}</p> : null}
  </div>;
}
