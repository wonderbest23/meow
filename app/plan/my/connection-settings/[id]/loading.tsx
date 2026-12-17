import { SubScreen } from "../../SubScreen";

/* 들어가는 동안에도 진짜 화면과 같은 머리(← + 제목)를 먼저 그린다(route-loading 시험) */
export default function Loading() { return <SubScreen id="connection-settings" title="연결 권한 · 공유" tone="white" back={{ href: "/plan/my/connection-settings", label: "연결 목록으로 돌아가기" }} />; }
