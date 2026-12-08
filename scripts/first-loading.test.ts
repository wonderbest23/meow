import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/*
 * 첫 로딩은 한 모양(2026-12-07 사장님: "화면 첫로딩도 고급스럽게 … 홈페이지처럼 나사 배경으로").
 * 예전엔 앱 껍데기는 검은 바탕 + 숨 쉬는 로고, 웹 첫 로딩은 흰 바탕 점 셋 — 같은 '첫 로딩'이 자리마다 제각각이었다.
 *   1) 모든 loading.tsx 는 자기 돌림표를 그리지 않는다 — 표시는 공용 부품(FirstLoading · PlanLoading, 또는 화면 틀의 loading 상태)으로만
 *   2) 앱 첫 로딩(app/loading.tsx)은 FirstLoading 하나 — 우주 그림 · 로고 · 진행 줄은 그 부품에만 있다
 *   3) 생김새 값은 우리 것 표(lib/look/ours.json firstLoading) 한 곳 — CSS 에 색을 직접 적지 않는다 · 움직임 줄이기면 멈춘다 · 고정 층이라 밀림 없음
 *   4) 바탕 그림은 가볍다(검은 화면이 길어지지 않게) — 그림 전에 CSS 별빛이 먼저 깔린다
 *   5) 앱 껍데기 시작 화면(iOS LaunchScreen · 덮개, 안드로이드 splash)도 같은 바탕색 · 같은 그림 · 같은 로고 크기 · 같은 진행 줄
 */
const read = (path: string) => readFileSync(path, "utf8");
const ours = JSON.parse(read("lib/look/ours.json")).firstLoading.vars as Record<string, string>;
const px = (value: string) => Number(value.replace(/px$/, ""));
const sec = (value: string) => Number(value.replace(/s$/, ""));
const BG = ours["--fl-bg"].toLowerCase();
const bgRgb = [1, 3, 5].map(at => parseInt(BG.slice(at, at + 2), 16));

function loadings(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return loadings(path);
    return name === "loading.tsx" ? [path] : [];
  });
}

/* 1) 모든 loading.tsx — 자기 돌림표 · 점 · 진행 글을 직접 그리지 않는다 */
{
  const files = loadings("app");
  assert.ok(files.length > 10, "loading.tsx 를 찾지 못했어요");
  const OWN_INDICATOR: [RegExp, string][] = [
    [/@keyframes|animation\s*:/, "자기 움직임(keyframes · animation)"],
    [/<svg\b/, "자기 그림(svg)"],
    [/\bSpinner\b|LoaderCircle|Loader2|\bLoader\b/, "따로 도는 표시(Spinner · Loader 아이콘)"],
    [/<Orbit\b/, "점 셋을 직접(PlanLoading 을 거쳐야 늦어질 때 다시 시도가 붙는다)"],
    [/role=["']status["']/, "자기 상태 알림"],
    [/(?<!=)>[^<>{}]*(불러오|기다려|로딩|준비하고)[^<>{}]*</, "화면에 보이는 진행 글"],
  ];
  const bad: string[] = [];
  for (const file of files) {
    /* 주석은 빼고 본다 — 설명 글에 '로딩'이 나와도 화면 글이 아니다 */
    const source = read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    for (const [pattern, why] of OWN_INDICATOR) if (pattern.test(source)) bad.push(`${file}: ${why}`);
  }
  assert.deepEqual(bad, [], `loading.tsx 가 로딩 표시를 제각각 그려요 — 공용 부품(components/first-loading.tsx · app/plan/PlanLoading.tsx)이나 화면 틀의 loading 상태를 쓰세요\n${bad.join("\n")}`);
}

/* 2) 앱 첫 로딩 = FirstLoading 하나, 우주 그림은 그 부품에만 */
{
  const root = read("app/loading.tsx");
  assert.match(root, /from "\.\.\/components\/first-loading"/, "app/loading.tsx 는 FirstLoading 을 쓴다");
  assert.match(root, /<FirstLoading\b/, "app/loading.tsx 는 FirstLoading 을 그린다");
  assert.ok(!/PlanLoading/.test(root), "앱 첫 로딩에 예전 점 셋(PlanLoading)이 남으면 안 된다");
  const component = read("components/first-loading.tsx");
  assert.match(component, /"\/loading\/space-portrait\.webp"/);
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) { if (name !== "node_modules") walk(path); continue; }
      if (!/\.(tsx?|css)$/.test(name) || path === join("components", "first-loading.tsx")) continue;
      const source = read(path);
      if (source.includes("/loading/space-portrait") || source.includes("first-loading.module.css")) offenders.push(path);
    }
  };
  walk("app"); walk("components");
  assert.deepEqual(offenders, [], `첫 로딩의 우주 모양을 따로 그리는 곳 — FirstLoading 을 가져다 쓰세요: ${offenders.join(", ")}`);
}

/* 3) 값은 표 한 곳 · 움직임 줄이기 · 고정 층 · 부드럽게 사라짐 */
{
  const css = read("components/first-loading.module.css");
  const used = new Set([...css.matchAll(/var\((--fl-[\w-]+)/g)].map(match => match[1]));
  for (const name of used) assert.ok(name in ours, `CSS 의 ${name} 가 우리 것 표(firstLoading)에 없어요`);
  for (const name of Object.keys(ours)) assert.ok(used.has(name), `표의 ${name} 를 CSS 가 쓰지 않아요(안 쓰는 값은 지우세요)`);
  const noComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/#[0-9a-f]{3,8}\b|rgba?\(/i.test(noComments), "첫 로딩 CSS 에 색을 직접 적지 않는다 — 표의 var(--fl-…)만");
  assert.match(noComments, /\.root\s*\{[^}]*position:\s*fixed;[^}]*inset:\s*0/, "로딩은 화면에 고정된 한 층 — 그림이 늦게 와도 밀리지 않는다");
  assert.match(noComments, /\.space\s*\{[^}]*position:\s*absolute;[^}]*object-fit:\s*cover/, "우주 그림은 고정 층 안에서 화면을 채운다");
  const reduce = noComments.match(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*)\}\s*$/)?.[1] ?? "";
  assert.match(reduce, /\.space\s*\{[^}]*animation:\s*none/, "움직임 줄이기면 그림이 멈춘다");
  assert.match(reduce, /\.bar::after\s*\{[^}]*animation:\s*none/, "움직임 줄이기면 진행 줄의 빛이 멈춘다");
  const component = read("components/first-loading.tsx");
  assert.match(component, /oursVars\("firstLoading"\)/, "부품은 표의 변수를 style 로 받는다");
  assert.match(component, /dataset\.leaving = ""/, "화면 안 이동: 진짜 화면으로 넘어갈 때 서서히 사라진다");
  /* 첫 문서 로딩은 React 가 그리지 않아(서버가 흘려보낸 로딩을 브라우저가 갈아 끼움) 효과가 돌지 않는다 — 첫 HTML 의 스크립트가 같은 일을 한다 */
  const ssr = component.match(/const SSR_LEAVE = `([^`]*)`/)?.[1] ?? "";
  for (const piece of ["MutationObserver", "data-leaving", "prefers-reduced-motion", "data-first-loading-ghost"]) assert.ok(ssr.includes(piece), `첫 문서 로딩: 갈아 끼워지는 순간 사본을 띄워 서서히 사라진다(움직임 줄이기면 없이) — ${piece}`);
  assert.match(component, /<script dangerouslySetInnerHTML=\{\{ __html: SSR_LEAVE \}\} \/>/, "그 스크립트는 로딩과 함께 첫 HTML 에 온다");
  assert.match(component, /reducedMotion\(\)/, "움직임 줄이기면 사라지는 움직임도 없다");
  assert.match(component, /html:has\(\[data-first-loading\]\)[^`]*background:\$\{BG\}/, "로딩 동안 문서 바탕도 같은 우주색(앱 상태바 자리가 흰 띠가 되지 않게)");
  assert.ok(!/data-app-theme|prefers-color-scheme|--ui-|--app-/.test(component + css), "밝은/어두운 테마와 상관없이 같은 모양");
}

/* 4) 가벼운 그림 + 그 전에 별빛 */
{
  const size = statSync("public/loading/space-portrait.webp").size;
  assert.ok(size < 40_000, `첫 로딩 바탕 그림이 무거워요(${size}바이트) — 40KB 아래로`);
  assert.ok(existsSync("public/today-startup-mark-2026-128.webp"), "로고 그림");
  assert.match(read("components/first-loading.module.css"), /\.stars\s*\{[\s\S]*?radial-gradient/, "그림이 오기 전에도 CSS 별빛이 먼저 깔린다");
}

/* 5) 앱 껍데기 — 같은 바탕색 · 같은 그림 · 같은 로고 크기 · 같은 진행 줄(앱 새 빌드 뒤 보임) */
{
  const mark = px(ours["--fl-mark"]);
  const config = JSON.parse(read("mobile/capacitor.config.json")) as { backgroundColor: string };
  assert.equal(config.backgroundColor.toLowerCase(), BG, "웹뷰 바탕색 = 첫 로딩 바탕색");

  /* iOS 시작 화면 */
  const launch = read("mobile/ios/App/App/Base.lproj/LaunchScreen.storyboard");
  assert.match(launch, /image="LaunchSpace"/, "iOS 시작 화면에 우주 그림");
  assert.match(launch, /contentMode="scaleAspectFill" image="LaunchSpace"/, "우주 그림은 화면을 채운다");
  const logoConstraints = [...launch.matchAll(/<constraint firstAttribute="(width|height)" constant="(\d+)"/g)].map(match => Number(match[2]));
  assert.deepEqual(logoConstraints, [mark, mark], "iOS 시작 화면 로고 크기 = 첫 로딩 로고 크기");
  const color = launch.match(/<color key="backgroundColor" red="([\d.]+)" green="([\d.]+)" blue="([\d.]+)"/);
  assert.ok(color, "iOS 시작 화면 바탕색");
  assert.deepEqual(color!.slice(1, 4).map(value => Math.round(Number(value) * 255)), bgRgb, "iOS 시작 화면 바탕색 = 첫 로딩 바탕색");
  assert.ok(existsSync("mobile/ios/App/App/Assets.xcassets/LaunchSpace.imageset/LaunchSpace.jpg"));

  /* iOS 덮개(페이지가 뜰 때까지) */
  const swift = read("mobile/ios/App/App/AppDelegate.swift");
  const constant = (name: string) => Number(swift.match(new RegExp(`static let ${name}: CGFloat = ([\\d.]+)`))?.[1]);
  assert.equal(constant("markSize"), mark, "덮개 로고 크기");
  assert.equal(constant("barWidth"), px(ours["--fl-bar-w"]), "덮개 진행 줄 폭");
  assert.equal(constant("barHeight"), px(ours["--fl-bar-h"]), "덮개 진행 줄 두께");
  assert.equal(constant("barBottom"), px(ours["--fl-bar-bottom"]), "덮개 진행 줄 바닥 거리");
  assert.equal(constant("barSegment"), px(ours["--fl-bar-seg"]), "덮개 진행 줄 빛 길이");
  assert.match(swift, new RegExp(`UIColor\\(red: ${bgRgb[0]} / 255, green: ${bgRgb[1]} / 255, blue: ${bgRgb[2]} / 255`), "덮개 바탕색 = 첫 로딩 바탕색");
  assert.match(swift, /UIImage\(named: "LaunchSpace"\)/, "덮개에 같은 우주 그림");
  assert.match(swift, new RegExp(`drift\\.toValue = ${ours["--fl-drift"]}\\b`), "덮개 그림이 다가오는 정도");
  assert.match(swift, new RegExp(`drift\\.duration = ${sec(ours["--fl-drift-period"])}\\b`), "덮개 그림이 다가오는 시간");
  assert.match(swift, new RegExp(`sweep\\.duration = ${sec(ours["--fl-bar-period"])}\\b`), "덮개 진행 줄 빛 주기");
  assert.match(swift, new RegExp(`withDuration: ${sec(ours["--fl-out"])},`), "덮개도 같은 시간에 서서히 사라진다");
  assert.match(swift, /isReduceMotionEnabled \{[\s\S]*?return\s*\}/, "움직임 줄이기면 덮개도 멈춘다");
  assert.ok(!/forKey: "pulse"/.test(swift), "예전 숨 쉬는 로고는 없앴다");

  /* 안드로이드 시작 화면 */
  const res = "mobile/android/app/src/main/res";
  const splash = read(`${res}/drawable/splash.xml`);
  assert.match(splash, new RegExp(`android:color="${BG}"`, "i"), "안드로이드 시작 화면 바탕색 = 첫 로딩 바탕색");
  assert.match(splash, /@drawable\/splash_space/, "안드로이드 시작 화면에 같은 우주 그림");
  assert.match(splash, /@drawable\/splash_mark/, "안드로이드 시작 화면 로고");
  assert.ok(existsSync(`${res}/drawable-nodpi/splash_space.jpg`));
  /* 밀도별 splash.png 가 남으면 splash.xml 보다 앞서 예전 검은 그림이 뜬다 */
  const leftovers = readdirSync(res).filter(dir => dir.startsWith("drawable") && existsSync(join(res, dir, "splash.png")));
  assert.deepEqual(leftovers, [], `예전 검은 시작 그림이 남았어요: ${leftovers.join(", ")}`);
  for (const [dir, factor] of [["mdpi", 1], ["hdpi", 1.5], ["xhdpi", 2], ["xxhdpi", 3], ["xxxhdpi", 4]] as const) {
    const png = readFileSync(`${res}/drawable-${dir}/splash_mark.png`);
    assert.equal(png.readUInt32BE(16), mark * factor, `안드로이드 로고(${dir}) = ${mark}dp`);
  }
  assert.match(read(`${res}/values/styles.xml`), new RegExp(`windowSplashScreenBackground">${BG}<`, "i"), "안드로이드 12 이상 시작 화면 바탕색");
}

/* 6) 앱 껍데기의 XML 은 빌드 도구가 읽을 수 있어야 한다 — 주석 안에 "--" 가 있으면 안드로이드 빌드가 통째로 멈춘다(2026-12-08 실제 빌드에서 발견) */
{
  const xmlFiles = (dir: string): string[] =>
    readdirSync(dir).flatMap(name => {
      const path = join(dir, name);
      if (name === "build" || name === "node_modules" || name === ".gradle") return [];
      if (statSync(path).isDirectory()) return xmlFiles(path);
      return /\.(xml|storyboard|plist|entitlements)$/.test(name) ? [path] : [];
    });
  const roots = ["mobile/android/app/src", "mobile/plugins/device-browser/android/src", "mobile/ios/App/App", "mobile/ios/App/OneulWidgets"];
  const files = roots.filter(existsSync).flatMap(xmlFiles);
  assert.ok(files.length > 10, "앱 껍데기 XML 을 찾았다");
  const bad = files.flatMap(path =>
    [...read(path).matchAll(/<!--([\s\S]*?)-->/g)]
      .filter(found => found[1].includes("--") || found[1].endsWith("-"))
      .map(found => `${path}: ${found[1].trim().slice(0, 40)}`),
  );
  assert.deepEqual(bad, [], `XML 주석 안에 "--" 가 있어요(빌드가 멈춥니다): ${bad.join(" | ")}`);
}

console.log("first-loading: ok");
