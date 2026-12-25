import { OPEN_BACK, OPEN_TEXT } from "../../../../../lib/open/open-config";
import { SubScreen } from "../../../my/SubScreen";

/* 들어가는 동안에도 진짜 화면과 같은 틀(하위 화면 ← + 제목)을 먼저 그린다(route-loading 시험) */
export default function Loading() { return <SubScreen id="open-business" title={OPEN_TEXT.title} tone="white" back={OPEN_BACK} />; }
