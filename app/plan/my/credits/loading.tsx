import { SubScreen } from "../SubScreen";
import { CREDITS_TITLE } from "./Credits";

/* 들어가는 동안에도 진짜 화면과 같은 머리(← + 제목)를 먼저 그린다(route-loading 시험) */
export default function Loading() { return <SubScreen id="credits" title={CREDITS_TITLE} tone="white" />; }
