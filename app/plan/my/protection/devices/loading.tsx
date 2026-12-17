import { SubScreen } from "../../SubScreen";

/* 들어가는 동안에도 진짜 화면과 같은 머리(← + 제목)를 먼저 그린다(route-loading 시험) */
export default function Loading() { return <SubScreen id="login-devices" title="로그인된 기기" tone="white" back={{ href: "/plan/my/protection", label: "계정 보호로 돌아가기" }} />; }
