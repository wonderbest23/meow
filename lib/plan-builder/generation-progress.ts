/*
 * 사업계획서 제작 진행 계산 — 이번 제작(__coach_generation)이 맡은 장 가운데 이번 기준(revision)으로 완성된 장을 센다.
 * 예전 기준으로 써 둔 장은 아직 다시 쓰는 중으로 본다.
 */
export type GenerationProgress = {
  total: number; done: number; active: boolean; startedAt: string | null;
  sections: Array<{ key: string; title: string; done: boolean }>;
  /** 이번 작업에서 장이 저장되는 빠르기 — 첫 장이 저장된 시각과 그 뒤로 저장된 장 수(첫 장 포함). 아직 없으면 null */
  pace?: { firstAt: string; count: number } | null;
};

export function generationProgress(
  generation: { keys?: string[]; revision?: number; dispatchAt?: string } | undefined,
  sections: Record<string, { markdown?: string; html?: string; coachRevision?: number; edited?: boolean; locked?: boolean; generatedAt?: string } | undefined>,
  titles: Record<string, string>,
): GenerationProgress {
  const keys = Array.isArray(generation?.keys) ? generation!.keys : [];
  const list = keys.map(key => {
    const section = sections[key];
    const written = !!(section?.markdown?.trim() || section?.html?.trim());
    // 직접 고치거나 잠근 장은 작업이 다시 쓰지 않고 건너뛴다(section-service) — 끝난 것으로 세야 '다 됐다'에 닿는다
    return { key, title: titles[key] ?? key, done: written && (generation?.revision == null || section?.coachRevision === generation.revision || !!section?.edited || !!section?.locked) };
  });
  const done = list.filter(item => item.done).length;
  const start = Date.parse(generation?.dispatchAt ?? "");
  const saved = Number.isFinite(start) ? list.flatMap(item => { const at = item.done ? Date.parse(sections[item.key]?.generatedAt ?? "") : NaN; return at >= start ? [at] : []; }) : [];
  return { total: list.length, done, active: list.length > 0 && done < list.length, startedAt: generation?.dispatchAt ?? null, sections: list, pace: saved.length ? { firstAt: new Date(Math.min(...saved)).toISOString(), count: saved.length } : null };
}

/*
 * 남은 시간 — 시작 시각과 지금까지 쓴 장 수로 한 장에 걸린 평균을 내어 남은 장 수만큼 곱한다.
 * 아직 한 장도 못 썼으면(평균을 모름) null — 화면은 '보통 5분 안팎'으로 둔다. 분 단위로 올림.
 * 첫 장이 나오기 전에 시세를 찾는 시간이 있다(whole-plan-service.ts findPlanFacts). 그 시간을 장마다 걸린 시간으로 세면 첫 장 뒤에 '약 18분 남음'이 된다 —
 * 저장되는 빠르기(pace)를 알면 첫 장부터 센다. 세 장이 저장되기 전에는 빠르기를 믿을 수 없어 null.
 */
export function generationEta(state: Pick<GenerationProgress, "done" | "total" | "startedAt" | "pace"> | null | undefined, now: number): string | null {
  if (!state?.startedAt || state.done <= 0 || state.done >= state.total) return null;
  if (state.pace && state.pace.count < 3) return null;
  const elapsed = now - Date.parse(state.pace?.firstAt ?? state.startedAt);
  if (!Number.isFinite(elapsed) || elapsed <= 0) return null;
  const left = elapsed / (state.pace ? state.pace.count - 1 : state.done) * (state.total - state.done);
  /* '곧 끝나요'는 80% 이상 썼을 때만 — 3/10 에서 보였다(r37 휴대폰 점검). 그 전에 1분 안쪽이면 '약 1분 남음' */
  if (left < 60_000) return state.done / state.total >= 0.8 ? "곧 끝나요" : "약 1분 남음";
  return `약 ${Math.ceil(left / 60_000)}분 남음`;
}
