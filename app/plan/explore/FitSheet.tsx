"use client";

import { useT } from "../../../lib/i18n/client";
import { HUB_TEXT as TEXT } from "../../../lib/startup-hub/text";
import { SheetFrame } from "./ExploreBar";
import StartupMatchProfile from "./StartupMatchProfile";
import type { TasteBox } from "./use-taste";
import explore from "./explore.module.css";

/*
 * 내 조건 — 세 화면(맡길 일 · 사업 구경 · 창업 정보)이 같이 쓰는 조건 하나. 고르는 순간 바로 순서가 바뀐다(저장 단추 없음). [맞추기] 안의 '내 조건' 줄에서 연다.
 * 이 기기에만 남고 서버로 가지 않는다. [지우기]는 고른 것과 본 것(배운 순서)을 함께 지운다.
 */
export default function FitSheet({ taste, onClose }: { taste: TasteBox; onClose(): void }) {
  const t = useT();
  return <SheetFrame title={TEXT.own} mark={{ "data-explore-fit": "" }} onClose={onClose}>
    <p className={explore.sheetLine}>{TEXT.fitLine}</p>
    <StartupMatchProfile profile={taste.profile} onChange={taste.setProfile} onClear={taste.clear} onClose={onClose} t={t} />
  </SheetFrame>;
}
