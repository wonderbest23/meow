import { WORK_MAP_TEXT } from "../../../../lib/staff-map/text";
import { SubScreen } from "../../my/SubScreen";

/* 들어가는 동안에도 진짜 화면과 같은 머리(← + 제목)를 먼저 그린다(route-loading 시험) */
export default function Loading() { return <SubScreen id="work-map" title={WORK_MAP_TEXT.title} tone="white" back={{ href: "/plan/people", label: WORK_MAP_TEXT.back }} />; }
