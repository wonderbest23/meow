/** 머리줄 가운데의 대화 상대 이름 — 우리 서비스 이름(참고 앱의 캐릭터 이름 · 그림을 쓰지 않는다) */
export const TALK_PARTNER = "오늘창업";
/** 일하는 동안 머리줄 이름 알약이 여는 곳 — 프로필이 켜진 계정은 프로필(talk-memory.tsx TALK_PROFILE_HREF · talk-profile.tsx), 그 밖은 내 설정. 눌리지 않는 단추 모양을 두지 않는다 */
export const TALK_SETTINGS_HREF = "/plan/my";
export const TALK_PILL_LABEL = { profile: `${TALK_PARTNER} 프로필`, settings: `${TALK_PARTNER} 내 설정` } as const;
