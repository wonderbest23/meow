import { MY_SUB_SCREENS } from "../../../../lib/prefs/settings-menu";
import { SubScreen } from "../SubScreen";

/* 들어가는 동안에도 진짜 화면과 같은 머리(← + 제목)를 먼저 그린다(route-loading 시험) */
export default function Loading() { return <SubScreen id="privacy" title={MY_SUB_SCREENS.privacy.title} tone="white" />; }
