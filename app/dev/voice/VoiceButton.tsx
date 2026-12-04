import { AudioLines } from "lucide-react";
import type { VoiceStatus } from "../../../lib/voice/config";

/*
 * 음성 단추 — 꺼져 있으면(열쇠가 없거나 연결 코드가 없으면) 눌리지 않는 단추로 그리고 그 아래 한 줄만 보인다. 오류를 내지 않는다.
 * 모양(className)은 쓰는 화면이 넘긴다.
 */
export function VoiceButton({ status, onStart, className, lineClassName }: { status: Pick<VoiceStatus, "enabled" | "line">; onStart(): void; className?: string; lineClassName?: string }) {
  const on = status.enabled === true;
  return <>
    <button type="button" className={className} aria-label="음성 대화 시작" disabled={!on} data-voice-button={on ? "on" : "off"} onClick={on ? onStart : undefined}><AudioLines aria-hidden /></button>
    {!on && status.line ? <p className={lineClassName} data-voice-off-line>{status.line}</p> : null}
  </>;
}
