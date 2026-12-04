import { notFound } from "next/navigation";
import theme from "../../../components/workspace-theme.module.css";
import { liveVoiceStatus } from "../../../lib/voice/providers";
import VoiceDemo from "./VoiceDemo";

/* 음성 대화 뼈대 시연 — 개발 전용(운영에서는 열리지 않는다). 가짜 업체로 대본을 흘려 통화 상태가 바뀌는 것을 보여 준다. 마이크 권한을 요청하지 않는다 */
export default function VoicePreview() {
  if (process.env.NODE_ENV !== "development") notFound();
  // 실제 업체 열쇠가 있는지는 켜짐/꺼짐만 화면에 넘긴다(값 · 이름은 넘기지 않는다)
  const live = liveVoiceStatus(process.env);
  return <div className={`plan-ui ${theme.theme}`} data-voice-preview><style>{"body:has([data-voice-preview]) .support-chat-widget { display: none; }"}</style>
    <VoiceDemo live={{ enabled: live.enabled, line: live.line }} />
  </div>;
}
