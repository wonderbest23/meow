import { SubScreen } from "../../../my/SubScreen";
import { SHOWCASE_BACK, SHOWCASE_DETAIL_TITLE } from "./ShowcaseDetail";

/* 들어가는 동안에도 진짜 화면과 같은 틀(하위 화면 ← + 제목)을 먼저 그린다(route-loading 시험) */
export default function Loading() { return <SubScreen id="showcase" title={SHOWCASE_DETAIL_TITLE} tone="white" back={SHOWCASE_BACK} />; }
