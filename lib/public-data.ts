/*
 * 큰 데이터 파일(public/data/…)을 서버에서 필요할 때만 읽는다.
 *
 * 왜(2026-11-30): 서버 묶음(Cloudflare Worker)이 gzip 9.8MB로 한도 10MB 앞까지 찼고, 5분쯤 쉰 뒤 첫 손님은 서버를 띄우는 데만
 * 약 0.7초를 기다렸다. 묶음 안의 JSON(세부 업종 표 1.8MB · 홈페이지 디자인 27개 1.6MB, 한글이 \uXXXX 로 바뀌어 더 커진다)은
 * 쓰지 않는 요청에서도 서버를 띄울 때마다 함께 읽힌다. 그래서 묶음 밖 정적 파일로 두고, 쓰는 길에서만 읽는다.
 *
 * 운영(Cloudflare): ASSETS 바인딩으로 같은 워커의 정적 파일을 읽는다(인터넷을 거치지 않는다).
 * 내 컴퓨터(next dev · next start · 시험 스크립트): 저장소의 public/ 폴더에서 바로 읽는다.
 */

type AssetsBinding = { fetch(input: Request | URL | string): Promise<Response> };

async function assetsBinding(): Promise<AssetsBinding | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const env = (await getCloudflareContext({ async: true })).env as unknown as { ASSETS?: AssetsBinding };
    return env.ASSETS ?? null;
  } catch {
    return null;
  }
}

/** path 는 public/ 아래 경로("/data/kind-rules.json"). 없거나 읽지 못하면 오류를 던진다. */
export async function readPublicJson<T>(path: string): Promise<T> {
  if (!/^\/data\/[a-z0-9/_.-]+\.json$/i.test(path) || path.includes("..")) throw new Error(`bad public data path: ${path}`);
  const assets = await assetsBinding();
  if (assets) {
    const response = await assets.fetch(new URL(path, "https://assets.local")).catch(() => null);
    if (response?.ok) return (await response.json()) as T;
  }
  const [{ readFile }, { join }] = await Promise.all([import("node:fs/promises"), import("node:path")]);
  return JSON.parse(await readFile(join(process.cwd(), "public", path), "utf8")) as T;
}
