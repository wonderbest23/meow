import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/*
 * 첫 로딩은 한 모양(2026-12-07 사장님: "화면 첫로딩도 고급스럽게 … 홈페이지처럼 나사 배경으로").
 * 예전엔 앱 껍데기는 검은 바탕 + 숨 쉬는 로고, 웹 첫 로딩은 흰 바탕 점 셋 — 같은 '첫 로딩'이 자리마다 제각각이었다.
 *   1) 모든 loading.tsx 는 자기 돌림표를 그리지 않는다 — 표시는 공용 부품(FirstLoading · PlanLoading, 또는 화면 틀의 loading 상태)으로만
 *   2) 앱 첫 로딩(app/loading.tsx)은 FirstLoading 하나 — 그림 · 로고는 그 부품에만 있다
 *   3) 생김새 값은 우리 것 표(lib/look/ours.json firstLoading) 한 곳 — CSS 에 색을 직접 적지 않는다 · 움직임 줄이기면 멈춘다 · 고정 층이라 밀림 없음
 *   4) 그림은 가볍고(검은 화면이 길어지지 않게) 뭉개지지 않는다 — 그림 전에 CSS 별빛이 먼저 깔린다
 *   5) 앱 껍데기 시작 화면(iOS LaunchScreen · 덮개, 안드로이드 splash)도 같은 바탕색 · 같은 그림 · 같은 크기
 *
 * 2026-12-08 사장님: "우주 속으로 게이지가 돌아가는 느낌으로 … 너무 오래된 앱 같아".
 * 2026-12-30 사장님: "로딩디자인도 좀 허접한것같은데?" — 뭉개진 그림 위에 고리 · 궤도 점 · 다가오는 별을 겹쳐 그린 탓이었다. 그 모양이 어긴 일반 규칙:
 *   3-가) 그림 하나 · 움직임 하나 — 층은 별 · 빛 · 로고 셋뿐이고, 되풀이해 움직이는 것은 빛 하나다. 표시를 그림 위에 덧그리지 않는다
 *   3-나) 움직이는 층은 하나도 빠짐없이 '움직임 줄이기'에서 멈춘다(층을 더할 때마다 따로 적지 않아도 이 시험이 잡는다)
 *   3-다) 로고는 그림자 안에 넉넉히 들어간다 — 빛이 로고를 가로지르지 않는다
 *   3-마) 비치지 않는 그림은 맨 아래 — 도는 네모가 다른 층(별)을 덮어 껐다 켰다 하지 않는다(같은 날 독립 대조)
 *   3-라) 사라지는 사본은 돌던 자리에서 이어 돈다(처음 각도로 튀지 않게, --loading-t)
 *   4-가) 보이는 크기보다 화소가 많은 그림만 쓴다(휴대폰 화면은 1px 에 화소가 2~3개 — 540px 그림을 812px 높이로 늘여 뭉개졌다)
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

/* 2) 앱 첫 로딩 = FirstLoading 하나, 그림은 그 부품에만 */
{
  const root = read("app/loading.tsx");
  assert.match(root, /from "\.\.\/components\/first-loading"/, "app/loading.tsx 는 FirstLoading 을 쓴다");
  assert.match(root, /<FirstLoading\b/, "app/loading.tsx 는 FirstLoading 을 그린다");
  assert.ok(!/PlanLoading/.test(root), "앱 첫 로딩에 예전 점 셋(PlanLoading)이 남으면 안 된다");
  const component = read("components/first-loading.tsx");
  assert.match(component, /"\/loading\/light\.webp"/);
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) { if (name !== "node_modules") walk(path); continue; }
      if (!/\.(tsx?|css)$/.test(name) || path === join("components", "first-loading.tsx")) continue;
      const source = read(path);
      if (source.includes("/loading/light") || source.includes("first-loading.module.css")) offenders.push(path);
    }
  };
  walk("app"); walk("components");
  assert.deepEqual(offenders, [], `첫 로딩의 모양을 따로 그리는 곳 — FirstLoading 을 가져다 쓰세요: ${offenders.join(", ")}`);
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
  assert.match(noComments, /\.light\s*\{[^}]*position:\s*absolute;[^}]*top:\s*50%;[^}]*left:\s*50%/, "빛은 로고와 같은 한가운데가 중심");
  assert.match(noComments, /\.mark\s*\{[^}]*top:\s*50%;[^}]*left:\s*50%/, "로고는 화면 한가운데");
  const reduce = noComments.match(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*)\}\s*$/)?.[1] ?? "";
  const outside = noComments.replace(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*\}\s*$/, "").replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
  const rules = [...outside.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(rule => ({ selectors: rule[1].split(",").map(selector => selector.trim()), body: rule[2] }));
  /* 3-가) 그림 하나 · 움직임 하나 */
  const layers = [...new Set([...outside.matchAll(/\.([a-zA-Z][\w-]*)/g)].map(match => match[1]))].filter(name => !["root", "srOnly"].includes(name)).sort();
  assert.deepEqual(layers, ["light", "mark", "stars"], "첫 로딩의 층은 별 · 빛 · 로고 셋뿐 — 고리 · 점 · 줄을 덧그리지 않는다");
  assert.ok(!/::?(before|after)\b|box-shadow|border(?!-radius)|conic-gradient/.test(outside.replace(/\.srOnly\s*\{[^}]*\}/, "")), "그림 위에 표시를 덧그리지 않는다(가짜 요소 · 그림자 · 테두리 · 둥근 호)");
  const looping = rules.filter(rule => /animation[^;]*\binfinite\b/.test(rule.body)).flatMap(rule => rule.selectors);
  assert.deepEqual(looping, [".light img"], "되풀이해 움직이는 것은 빛 하나");
  const turns = [...noComments.matchAll(/@keyframes\s+([\w-]+)\s*\{[^{}]*\{[^{}]*rotate\(/g)].map(match => match[1]);
  assert.deepEqual(turns, ["gaugeTurn"], "첫 로딩에서 도는 키프레임은 gaugeTurn 하나(시험 empty-state 가 예외로 둔 그 이름)");
  assert.match(noComments, /\.light img\s*\{[^}]*animation:\s*gaugeTurn var\(--fl-turn\) linear /, "도는 속도는 표에서 받는다");
  assert.ok(sec(ours["--fl-turn"]) >= 2 && sec(ours["--fl-turn"]) <= 5, "한 바퀴 2~5초 — 화면을 채운 그림이라 빠르면 어지럽고, 느리면 멈춘 듯하다");
  /* 3-나) 움직이는 층 전부 — animation 을 가진 선택자는 모두 '움직임 줄이기' 안에서 animation: none 을 받는다 */
  const moving = rules.filter(rule => /animation\s*:/.test(rule.body)).flatMap(rule => rule.selectors);
  assert.ok(moving.length >= 2, `움직이는 층(뜨기 · 돌기)을 찾았다 — ${moving.join(", ")}`);
  const stopped = new Set([...reduce.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(rule => /animation:\s*none/.test(rule[2])).flatMap(rule => rule[1].split(",").map(selector => selector.trim())));
  assert.deepEqual(moving.filter(selector => !stopped.has(selector)), [], "움직임 줄이기에서 멈추지 않는 층이 있어요");
  /* 3-다) 로고 대각선이 그림자 지름의 3/4 안 — 그림자 비율은 그림을 만드는 스크립트의 값 */
  const shadow = Number(read("scripts/art/first-loading-light.py").match(/^SHADOW, INNER = (\.\d+)/m)?.[1]);
  assert.ok(shadow > 0, "그림자 비율을 읽었다");
  assert.ok(px(ours["--fl-mark"]) * Math.SQRT2 <= px(ours["--fl-light"]) * shadow * .75, "로고가 그림자 안에 넉넉히 들어간다");
  const component = read("components/first-loading.tsx");
  assert.match(component, /oursVars\("firstLoading"\)/, "부품은 표의 변수를 style 로 받는다");
  assert.match(component, /dataset\.leaving = ""/, "화면 안 이동: 진짜 화면으로 넘어갈 때 서서히 사라진다");
  /* 첫 문서 로딩은 React 가 그리지 않아(서버가 흘려보낸 로딩을 브라우저가 갈아 끼움) 효과가 돌지 않는다 — 첫 HTML 의 스크립트가 같은 일을 한다 */
  const ssr = component.match(/const SSR_LEAVE = `([^`]*)`/)?.[1] ?? "";
  for (const piece of ["MutationObserver", "data-leaving", "prefers-reduced-motion", "data-first-loading-ghost"]) assert.ok(ssr.includes(piece), `첫 문서 로딩: 갈아 끼워지는 순간 사본을 띄워 서서히 사라진다(움직임 줄이기면 없이) — ${piece}`);
  assert.match(component, /<script dangerouslySetInnerHTML=\{\{ __html: SSR_LEAVE \}\} \/>/, "그 스크립트는 로딩과 함께 첫 HTML 에 온다");
  assert.match(component, /reducedMotion\(\)/, "움직임 줄이기면 사라지는 움직임도 없다");
  /* 3-마) 층의 차례 — 도는 네모 그림이 맨 아래 */
  const order = [...component.matchAll(/className=\{styles\.(\w+)\}/g)].map(match => match[1]).filter(name => layers.includes(name));
  assert.deepEqual(order, ["light", "stars", "mark"], "도는 그림이 별 · 로고를 덮지 않는다");
  assert.ok(!/z-index/.test(noComments.replace(/\.root\s*\{[^}]*\}/, "")), "층의 차례는 적힌 차례 그대로(z-index 로 뒤집지 않는다)");
  /* 3-라) 사본은 돌던 자리에서 이어 돈다 — 흐른 시간을 --loading-t 로 넘기고, 움직이는 층은 모두 그만큼 앞당겨 시작한다 */
  assert.ok(ssr.includes("--loading-t"), "첫 문서 로딩의 사본도 돌던 자리에서 이어 돈다");
  assert.match(component.replace(ssr, ""), /setProperty\("--loading-t"/, "화면 안 이동의 사본도 돌던 자리에서 이어 돈다");
  for (const rule of rules) if (/animation\s*:/.test(rule.body)) assert.match(rule.body, /animation:[^;]*var\(--loading-t, 0s\)/, `${rule.selectors.join(", ")} 는 사본에서 이어 움직인다(--loading-t)`);
  assert.match(component, /html:has\(\[data-first-loading\]\)[^`]*background:\$\{BG\}/, "로딩 동안 문서 바탕도 같은 우주색(앱 상태바 자리가 흰 띠가 되지 않게)");
  assert.ok(!/data-app-theme|prefers-color-scheme|--ui-|--app-/.test(component + css), "밝은/어두운 테마와 상관없이 같은 모양");
}

/* 4) 가볍고 뭉개지지 않는 그림 + 그 전에 별빛 */
/** webp 의 가로 · 세로 화소(VP8 · VP8L · VP8X) */
function webpSize(path: string): [number, number] {
  const file = readFileSync(path);
  const kind = file.toString("latin1", 12, 16);
  if (kind === "VP8X") return [file.readUIntLE(24, 3) + 1, file.readUIntLE(27, 3) + 1];
  if (kind === "VP8L") { const bits = file.readUInt32LE(21); return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1]; }
  return [file.readUInt16LE(26) & 0x3fff, file.readUInt16LE(28) & 0x3fff];
}
/** jpg 의 가로 · 세로 화소(SOF 표시) */
function jpegSize(path: string): [number, number] {
  const file = readFileSync(path);
  for (let at = 2; at < file.length; at += 2 + file.readUInt16BE(at + 2)) if (file[at + 1] >= 0xc0 && file[at + 1] <= 0xc3) return [file.readUInt16BE(at + 7), file.readUInt16BE(at + 5)];
  throw new Error(`${path}: 크기를 못 읽음`);
}
{
  const light = "public/loading/light.webp";
  const size = statSync(light).size;
  assert.ok(size < 40_000, `첫 로딩 그림이 무거워요(${size}바이트) — 40KB 아래로`);
  /* 4-가) 보이는 크기의 1.8배 이상 화소 */
  const [width, height] = webpSize(light);
  assert.equal(width, height, "돌리는 그림은 정사각형(한가운데가 회전 중심)");
  assert.ok(width >= px(ours["--fl-light"]) * 1.8, `첫 로딩 그림이 뭉개져요 — ${width}px 그림을 ${ours["--fl-light"]}로 보여요`);
  assert.deepEqual(webpSize("mobile/android/app/src/main/res/drawable-nodpi/splash_light.webp"), [width, height], "안드로이드 시작 화면도 같은 크기의 그림");
  assert.deepEqual(jpegSize("mobile/ios/App/App/Assets.xcassets/LaunchLight.imageset/LaunchLight.jpg"), [width, height], "아이폰 시작 화면도 같은 크기의 그림");
  assert.ok(existsSync("public/today-startup-mark-2026-128.webp"), "로고 그림");
  assert.match(read("components/first-loading.module.css"), /\.stars\s*\{[\s\S]*?radial-gradient/, "그림이 오기 전에도 CSS 별빛이 먼저 깔린다");
}

/* 5) 앱 껍데기 — 같은 바탕색 · 같은 그림 · 같은 크기(앱 새 빌드 뒤 보임) */
{
  const mark = px(ours["--fl-mark"]), light = px(ours["--fl-light"]);
  const config = JSON.parse(read("mobile/capacitor.config.json")) as { backgroundColor: string };
  assert.equal(config.backgroundColor.toLowerCase(), BG, "웹뷰 바탕색 = 첫 로딩 바탕색");

  /* iOS 시작 화면 */
  const launch = read("mobile/ios/App/App/Base.lproj/LaunchScreen.storyboard");
  assert.match(launch, /contentMode="scaleToFill" image="LaunchLight"/, "iOS 시작 화면에 같은 그림");
  const constraints = [...launch.matchAll(/<constraint firstAttribute="(width|height)" constant="(\d+)"/g)].map(match => Number(match[2]));
  assert.deepEqual(constraints, [light, light, mark, mark], "iOS 시작 화면의 빛 · 로고 크기 = 첫 로딩");
  const color = launch.match(/<color key="backgroundColor" red="([\d.]+)" green="([\d.]+)" blue="([\d.]+)"/);
  assert.ok(color, "iOS 시작 화면 바탕색");
  assert.deepEqual(color!.slice(1, 4).map(value => Math.round(Number(value) * 255)), bgRgb, "iOS 시작 화면 바탕색 = 첫 로딩 바탕색");
  assert.ok(existsSync("mobile/ios/App/App/Assets.xcassets/LaunchLight.imageset/LaunchLight.jpg"));

  /* iOS 덮개(페이지가 뜰 때까지) */
  const swift = read("mobile/ios/App/App/AppDelegate.swift");
  const constant = (name: string) => Number(swift.match(new RegExp(`static let ${name}: CGFloat = ([\\d.]+)`))?.[1]);
  assert.equal(constant("markSize"), mark, "덮개 로고 크기");
  assert.equal(constant("lightSize"), light, "덮개 빛 크기");
  assert.ok(!/CAShapeLayer|CAEmitter|CAGradientLayer|glowDot|orbit|ringView/.test(swift), "덮개에도 그림 위에 고리 · 점을 덧그리지 않는다");
  assert.match(swift, new RegExp(`UIColor\\(red: ${bgRgb[0]} / 255, green: ${bgRgb[1]} / 255, blue: ${bgRgb[2]} / 255`), "덮개 바탕색 = 첫 로딩 바탕색");
  assert.match(swift, /UIImage\(named: "LaunchLight"\)/, "덮개에 같은 그림");
  assert.match(swift, new RegExp(`spin\\.duration = ${sec(ours["--fl-turn"])}\\b`), "덮개 빛 한 바퀴");
  assert.equal([...swift.matchAll(/CABasicAnimation\(/g)].length, 1, "덮개도 움직임 하나");
  assert.match(swift, new RegExp(`withDuration: ${sec(ours["--fl-out"])},`), "덮개도 같은 시간에 서서히 사라진다");
  assert.match(swift, /isReduceMotionEnabled \{[\s\S]*?return\s*\}/, "움직임 줄이기면 덮개도 멈춘다");
  assert.ok(!/forKey: "pulse"/.test(swift), "예전 숨 쉬는 로고는 없앴다");

  /* 안드로이드 시작 화면 */
  const res = "mobile/android/app/src/main/res";
  const splash = read(`${res}/drawable/splash.xml`);
  assert.match(splash, new RegExp(`android:color="${BG}"`, "i"), "안드로이드 시작 화면 바탕색 = 첫 로딩 바탕색");
  assert.match(splash, /@drawable\/splash_light/, "안드로이드 시작 화면에 같은 그림");
  assert.match(splash, /@drawable\/splash_mark/, "안드로이드 시작 화면 로고");
  assert.match(splash, new RegExp(`android:width="${light}dp" android:height="${light}dp" android:gravity="center"`), "안드로이드 시작 화면의 빛 크기 = 첫 로딩");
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
