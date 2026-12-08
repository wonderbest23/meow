import type { SealedAccess, SealedRefView } from "../run/types";
import { ephemeralKeyRing } from "../vault-sealed/crypto";
import { MemorySealedStore } from "../vault-sealed/store";
import { SealedVault } from "../vault-sealed/vault";
import type { LoginTrial } from "./login-watch";
import { scopeHost } from "./scope";

/*
 * 시험 중인 로그인 — 손님이 금고 카드에 넣은 아이디 · 비밀번호는 사이트가 로그인을 받아 준 뒤에만 금고에 들어간다.
 * 규칙: 로그인이 틀리면 손님은 같은 자리에서 다시 넣을 수 있다 · 성공 전에는 저장하지 않는다(scripts/login-branches.test.ts). 언제 성공인지는 엔진이 본다(login-watch.ts).
 *   put      카드가 보낸 상자(작업 서버 공개키로 잠근 것 — 그대로는 못 연다)를 이 실행의 메모리 금고(열쇠도 메모리, 실행이 끝나면 사라짐)에 연다. 상자 원본은 성공하면 저장하려고 들고 있다
 *   refs     시험 중인 로그인이 있는 사이트는 저장된 옛 로그인 대신 그것을 보인다 — 엔진은 새 값을 넣는다(옛 값은 지우지 않는다)
 *   confirm  사이트가 로그인을 받아 줬다 — 들고 있던 상자를 진짜 금고에 저장한다(옛 값은 이때만 새 값으로 바뀐다). 엔진은 손님이 카드에서 '저장'을 고른 값(remembers)만 부른다
 *   remembers 카드의 '저장' 칸(remember: true) — 고르지 않은 값은 로그인에만 쓰고 저장하지 않는다(2026-12-08 사장님: 저장은 손님이 체크했을 때만)
 *   drop     로그인이 틀렸다 — 시험 값을 버린다. 진짜 금고는 그대로
 * 값은 어디에도 남지 않는다: 평문은 sink(드라이버에 넣는 순간) 안에만, 기록 · 로그 · 직렬화에는 겉모습도 없다.
 */
const TRIAL_OWNER = "trial";
type Opened = (into: SealedVault, owner: string, item: unknown) => Promise<{ ok: true; saved: SealedRefView[] } | { ok: false; field: string }>;
type Commit = (item: unknown) => Promise<boolean>;

export class TrialLogins implements SealedAccess, LoginTrial {
  private vault: SealedVault | null = null;
  /** 사이트(묶음 호스트) → 들고 있는 상자 · 메모리 금고 속 번호 */
  private held = new Map<string, { item: unknown; ids: Set<string>; remember: boolean }>();
  constructor(private readonly real: SealedAccess | undefined, private readonly opened: Opened, private readonly commit: Commit) {}

  private async inner() { return (this.vault ??= new SealedVault(new MemorySealedStore(), await ephemeralKeyRing())); }

  /** 카드가 보낸 로그인 상자를 시험 값으로 — 사이트 하나에 하나(새로 오면 앞의 것을 버린다) */
  async put(site: string, item: unknown): Promise<{ ok: true; saved: SealedRefView[] } | { ok: false; field: string }> {
    const host = scopeHost(site);
    if (!host) return { ok: false, field: "site" };
    await this.drop(host);
    const vault = await this.inner();
    const result = await this.opened(vault, TRIAL_OWNER, item);
    const remember = Boolean(item && typeof item === "object" && (item as { remember?: unknown }).remember === true);
    if (result.ok) this.held.set(host, { item, ids: new Set(result.saved.map((ref) => ref.id)), remember });
    return result;
  }
  /** 이 사이트에 시험 중인 로그인이 있는가 */
  has(site: string): boolean { return this.held.has(scopeHost(site)); }
  /** 손님이 카드에서 '저장'을 골랐는가 */
  remembers(site: string): boolean { return this.held.get(scopeHost(site))?.remember === true; }
  /** 이 금고 번호가 시험 값인가(엔진이 넣은 뒤 지켜볼 때) */
  owns(refId: string): boolean { return [...this.held.values()].some((held) => held.ids.has(refId)); }
  /** 손님이 화면을 넘겨받아 직접 했다 — 카드 값이 들어갔는지 엔진이 확인할 수 없으니 모두 버린다(확인되지 않은 값은 저장하지 않는다) */
  async dropAll(): Promise<void> { for (const host of [...this.held.keys()]) await this.drop(host); }
  /** 사이트가 로그인을 받아 줬다 — 진짜 금고에 저장(성공한 새 값으로만 옛 값이 바뀐다) */
  async confirm(site: string): Promise<boolean> {
    const host = scopeHost(site), held = this.held.get(host);
    if (!held) return false;
    const saved = await this.commit(held.item).catch(() => false);
    await this.drop(host);
    return saved;
  }
  /** 로그인이 틀렸다 — 시험 값을 버린다(진짜 금고는 그대로) */
  async drop(site: string): Promise<void> {
    const host = scopeHost(site), held = this.held.get(host);
    if (!held) return;
    this.held.delete(host);
    if (this.vault) for (const id of held.ids) await this.vault.remove(TRIAL_OWNER, id).catch(() => false);
  }

  async refs(): Promise<SealedRefView[]> {
    const trial = this.vault && this.held.size ? (await this.vault.refs(TRIAL_OWNER)).filter((ref) => [...this.held.values()].some((held) => held.ids.has(ref.id))) : [];
    const real = this.real ? await this.real.refs() : [];
    const hidden = new Set(trial.filter((ref) => ref.kind === "login" || ref.kind === "totp").map((ref) => `${ref.kind}:${scopeHost(ref.site)}`));
    return [...trial, ...real.filter((ref) => !hidden.has(`${ref.kind}:${scopeHost(ref.site)}`))];
  }
  async use(refId: string, part: Parameters<SealedAccess["use"]>[1], sink: (plain: string) => Promise<void>, at?: { host: string }): Promise<void> {
    if (this.vault && this.owns(refId)) return this.vault.use(TRIAL_OWNER, refId, part, sink, at);
    if (!this.real) throw new Error("금고가 없어요");
    return this.real.use(refId, part, sink, at);
  }
  async saveSession(site: string, label: string, data: string): Promise<void> {
    if (!this.real) throw new Error("금고가 없어요");
    return this.real.saveSession(site, label, data);
  }

  toJSON() { return "[시험 중인 로그인]"; }
  toString() { return "[시험 중인 로그인]"; }
}
