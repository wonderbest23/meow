"use client";

import { useEffect, useState } from "react";
import { loadAuthSession } from "../../../../lib/client/auth-session";
import { DeleteAccountRow, LogoutRow } from "../../me/AccountActions";
import meStyles from "../../me/PlanMe.module.css";
import { SubScreen } from "../../my/SubScreen";
import PlanGate from "../../PlanGate";
import PlanLoading from "../../PlanLoading";
import styles from "../settings.module.css";

/** 내 설정의 줄 이름과 같은 제목(lib/prefs/settings-menu.ts 'security' 줄) */
export const SECURITY_TITLE = "로그아웃 · 회원 탈퇴";

/*
 * 내 설정 › 로그아웃 · 회원 탈퇴 — 다른 내 설정 하위 화면과 같은 틀(app/plan/my/SubScreen: ← 원 + 가운데 제목 · 아래 탭 줄 없음 · 화면 전체가 스크롤).
 * 흰 바탕에 가는 테두리 목록(사장님 2026-12-17 남은 화면 맞추기 — 값 lib/look/frame-v2.json · 모양 settings.module.css .secList · 규칙 시험 scripts/rule-frame-v2.test.ts).
 * 2026-12-07 손님 375px 누르기: 옛 틀(떠 있는 아래 단추 둘 · 제목 두 번 · ‹ 단추)이었고, 탈퇴 칸을 펼치면 [탈퇴하기]/[취소]가 아래 띠에 걸려 스크롤되지 않았다.
 * 줄은 내 계정(/plan/me) 맨 아래와 같은 글자 줄(AccountActions look="plain") — 로그아웃 · 탈퇴의 흐름 · 문구(서버 확인 · 이메일 다시 입력 · 마지막 확인창)는 그대로다.
 */
export default function Security() {
  const [account, setAccount] = useState<{ authenticated: boolean; email: string | null } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    loadAuthSession().then(data => { if (alive) setAccount({ authenticated: !!data.authenticated, email: data.email ?? null }); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, []);
  const frame = (children: React.ReactNode) => <SubScreen id="security" title={SECURITY_TITLE} tone="white">{children}</SubScreen>;
  if (!account) return frame(failed ? <p className={styles.rowNotice} role="alert">로그인 상태를 확인하지 못했어요. 연결을 확인한 뒤 새로고침해 주세요.</p> : <PlanLoading fill note="계정 정보를 불러오는 중…" />);
  if (!account.authenticated) return frame(<PlanGate reason="login_required" />);
  return frame(<section className={`${meStyles.plainGroup} ${styles.secList}`} aria-label="계정 정리" data-security-rows="">
    <LogoutRow look="plain" />
    <DeleteAccountRow email={account.email} look="plain" />
  </section>);
}
