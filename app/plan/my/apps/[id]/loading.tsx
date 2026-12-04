import { APPS_HREF, APPS_TITLE } from "../../../../../lib/connect/apps";
import { SubScreen } from "../../SubScreen";

/* 들어가는 동안에도 진짜 화면과 같은 머리(← + 제목)를 먼저 그린다(route-loading 시험) */
export default function Loading() { return <SubScreen id="app" title={APPS_TITLE} tone="gray" back={{ href: APPS_HREF, label: "연결된 앱으로 돌아가기" }} />; }
