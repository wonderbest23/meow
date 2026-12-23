import table from "./device-keys.json";

/*
 * 기기 저장소 열쇠 표(lib/client/device-keys.json)를 읽어 '계정 것'을 지운다 — 이 기기(localStorage · sessionStorage)에 남긴 계정의 것이 다음 사람에게 넘어가지 않게.
 * 지우는 열쇠 이름은 표 한 곳에만 적는다. 여기에도, 부르는 쪽(lib/plan-builder/plan-store.ts)에도 다시 적지 않는다 — 새 열쇠를 만들면 표에 한 줄을 더하는 것으로 끝난다.
 *   logout    로그아웃 · 로그인 풀림(clearLocalState): 계정 것 전부
 *   boundary  서버가 확인해 준 계정이 기기 계정 표식의 계정과 달라진 순간: wipe 가 boundary 인 줄만(사업 저장본 묶음은 plan-store 가 주인별로 따로 다룬다)
 *             표식 없는 기기의 첫 로그인(firstLogin)에는 값마다 주인이 적히는 줄(stamped)만 본다 — 주인이 안 적히는 열쇠는 비회원이 쓰던 것이거나 새 계정이 방금 적은 것이라 건드리지 않는다
 * 표에 없는 열쇠는 건드리지 않는다(모르는 열쇠는 시험이 빨강으로 알린다 — scripts/rule-device-keys.test.ts).
 */
type StoreName = "local" | "session";
type Row = { store: string; match: string; key: string; class: string; wipe?: string; stamped?: boolean; group?: string };
const rows: Row[] = table.keys;

/** 기기 계정 표식의 열쇠 이름 — 이 기기 저장본이 어느 로그인 계정의 것인지 적는 칸(lib/plan-builder/plan-store.ts 가 적는다) */
export const DEVICE_ACCOUNT_MARK: string = table.accountMark;

/** 저장소 — 맨 이름(localStorage · sessionStorage)으로 읽는다. 앞에서부터 plan-store 의 지우기가 그렇게 읽었다(같은 저장소를 본다) */
function storageOf(store: StoreName): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    if (store === "local") return typeof localStorage === "undefined" ? null : localStorage;
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch { return null; }
}
/** 열쇠 하나가 표의 어느 줄인가 — 이름이 그대로 같은 줄이 먼저, 아니면 가장 긴 앞머리 */
function rowOf(store: StoreName, key: string): Row | null {
  let best: Row | null = null;
  for (const row of rows) {
    if (row.store !== store) continue;
    if (row.match === "exact") { if (row.key === key) return row; continue; }
    if (key.startsWith(row.key) && (!best || row.key.length > best.key.length)) best = row;
  }
  return best;
}
/** 저장소에 있는 열쇠 이름들 — 이름을 세어 주지 않는 저장소면 빈 목록(이름이 그대로인 줄은 아래에서 따로 지운다) */
function namesIn(storage: Storage): string[] {
  const names: string[] = [];
  try {
    const count = Number(storage.length);
    for (let index = 0; index < count; index++) { const name = storage.key(index); if (typeof name === "string") names.push(name); }
  } catch { /* 셀 수 없는 저장소 */ }
  return names;
}

type Keep = (store: StoreName, key: string, value: string | null) => boolean;
function wipe(pick: (row: Row) => boolean, keep?: Keep) {
  for (const store of ["local", "session"] as const) {
    const storage = storageOf(store);
    if (!storage) continue;
    const names = new Set(namesIn(storage));
    for (const row of rows) if (row.store === store && row.match === "exact") names.add(row.key);
    for (const key of names) {
      const row = rowOf(store, key);
      if (!row || row.class !== "account" || !pick(row)) continue;
      try {
        if (keep && keep(store, key, storage.getItem(key))) continue;
        storage.removeItem(key);
      } catch { /* 저장소가 막혀 있으면 지울 것도 없다 */ }
    }
  }
}

/**
 * 계정 것을 지운다.
 *   firstLogin 표식 없는 기기의 첫 로그인 — 값마다 주인이 적히는 줄(표의 stamped)만 본다(비회원이 쓰던 것을 처음 로그인하는 계정으로 잇는 것은 의도한 동작)
 *   keep       값마다 주인이 적히는 줄(stamped)에서 남길 값 — 지금 계정이 주인으로 적힌 값을 부르는 쪽이 가린다(주인을 읽는 법은 그 값을 적는 쪽이 안다)
 */
export function wipeAccountKeys(when: "logout" | "boundary", options: { firstLogin?: boolean; keep?: Keep } = {}) {
  const keep = options.keep;
  wipe((row) => when === "logout" || (row.wipe === "boundary" && (!options.firstLogin || row.stamped === true)),
    when === "boundary" && keep ? (store, key, value) => rowOf(store, key)?.stamped === true && keep(store, key, value) : undefined);
}

/** 표의 한 묶음(group)만 지운다 — 예: 쓰던 대화 입력(conversation-draft) */
export function wipeAccountGroup(group: string) {
  wipe((row) => row.group === group);
}
