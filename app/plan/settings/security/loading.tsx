import { SubScreen } from "../../my/SubScreen";
import { SECURITY_TITLE } from "./Security";

/* 들어가는 동안에도 진짜 화면과 같은 머리(← + 제목)를 먼저 그린다 */
export default function Loading() { return <SubScreen id="security" title={SECURITY_TITLE} tone="white" />; }
