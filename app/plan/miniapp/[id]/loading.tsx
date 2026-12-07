import { TalkFrame } from "../../talk/TalkFrame";

/* 들어가는 동안에도 진짜 화면과 같은 틀(미니앱 머리줄 — 탭 줄 없음, 실측 12-8)을 먼저 그린다(route-loading 시험) */
export default function Loading() { return <TalkFrame title="미니앱" state="loading" busy variant="miniapp" />; }
