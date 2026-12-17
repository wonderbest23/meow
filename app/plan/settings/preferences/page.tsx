import { PREFERENCES_SCREEN_TITLE } from "../../../../lib/prefs/settings-menu";
import { SubScreen } from "../../my/SubScreen";
import Preferences from "./Preferences";

/*
 * 화면 · 알림 설정(내 설정 › 화면 테마 · 알림 › 진행 단계 안내 문자 · 상담 답변 숫자가 여는 곳) — 내 설정 하위 화면 틀(SubScreen: ← 내 설정 · 아래 탭 줄 없음).
 * 흰 바탕 · 테두리 카드(사장님 2026-12-17 남은 화면 맞추기 — 값 lib/look/frame-v2.json sub.tone · 모양 app/plan/settings/settings.module.css 끝 덩어리).
 * 2026-12-07 점검 C-27: 예전 틀(AppFrame)이라 옛 2칸 아래 막대가 뜨고 ← 가 /plan/settings 로 갔다(규칙 시험 scripts/site-check-doors.test.ts)
 */
export default function PreferencesPage() {
  return <SubScreen id="preferences" title={PREFERENCES_SCREEN_TITLE} tone="white"><Preferences /></SubScreen>;
}
