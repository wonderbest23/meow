import { SubScreen } from "../../SubScreen";

/* 들어가는 동안에도 진짜 화면과 같은 머리(← + 제목)를 먼저 그린다(route-loading 시험) */
export default function Loading() { return <SubScreen id="two-factor" title="2단계 인증" tone="white" back={{ href: "/plan/my/protection", label: "계정 보호로 돌아가기" }} />; }
