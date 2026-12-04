import { phoneFrameHost } from "../client/phone-frame";
import { isNicepaySdkUrl, NICEPAY_ENDPOINTS } from "./nicepay-environment";

let pending: { url: string; promise: Promise<void> } | null = null;

export function loadNicepaySdk(url: unknown): Promise<void> {
  if (!isNicepaySdkUrl(url)) return Promise.reject(new Error("SDK_URL_INVALID"));
  if (typeof window === "undefined") return Promise.reject(new Error("SDK_BROWSER_REQUIRED"));
  /* 결제창은 맨 위 창에 뜬다 — 휴대폰 틀 안(폭 430px iframe)에 싣면 PC 결제창이 그 안에 갇힌다. 틀이 없으면 지금 창 그대로다 */
  const host = phoneFrameHost(), doc = host.document ?? document;
  if (pending) return pending.url === url ? pending.promise : Promise.reject(new Error("SDK_ENVIRONMENT_MISMATCH"));
  const scripts = Array.from(doc.scripts).filter(script => Object.values(NICEPAY_ENDPOINTS).some(endpoint => endpoint.sdk === script.src));
  if (scripts.some(script => script.src !== url) || (host.AUTHNICE && !scripts.some(script => script.src === url))) {
    return Promise.reject(new Error("SDK_ENVIRONMENT_MISMATCH"));
  }
  if (host.AUTHNICE) return Promise.resolve();
  const promise = new Promise<void>((resolve, reject) => {
    const existing = scripts.find(script => script.src === url);
    const script = existing ?? doc.createElement("script");
    const cleanup = () => { clearTimeout(timeout); script.removeEventListener("load", loaded); script.removeEventListener("error", failed); };
    const failed = () => { cleanup(); if (!existing) script.remove(); reject(new Error("SDK_LOAD_FAILED")); };
    const loaded = () => { if (!host.AUTHNICE) return failed(); cleanup(); resolve(); };
    const timeout = setTimeout(failed, 15_000);
    script.addEventListener("load", loaded, { once: true });
    script.addEventListener("error", failed, { once: true });
    if (!existing) { script.src = url; script.async = true; doc.head.appendChild(script); }
  });
  pending = { url, promise };
  void promise.catch(() => { pending = null; });
  return promise;
}
