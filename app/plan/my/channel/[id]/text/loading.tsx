import { CHANNEL_HREF, CHANNEL_STEPS } from "../../../../../../lib/channel/posts";
import { SubScreen } from "../../../SubScreen";

/* 들어가는 동안에도 진짜 화면과 같은 머리(← + 제목)를 먼저 그린다(route-loading 시험) */
export default function Loading() { return <SubScreen id="channel-text" title={CHANNEL_STEPS.text.title} tone="white" back={{ href: CHANNEL_HREF, label: CHANNEL_STEPS.text.back }} />; }
