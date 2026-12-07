package com.oneulstart.devicebrowser;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebChromeClient;
import android.widget.FrameLayout;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * 기기 안 브라우저(안드로이드) — iOS 의 DeviceBrowserPlugin.swift 와 같은 약속 · 같은 규칙(lib/agent/device/protocol.ts).
 * 서버 브라우저를 막는 사이트를 손님 휴대폰 안(이 앱 안 브라우저 화면)에서 열고, 웹(lib/agent/device/bridge.ts)이 넘겨준 걸음을 실행해 답한다.
 *
 * 지키는 것
 * - 그 사이트 화면에서 돌리는 코드는 앱에 든 assets/page-agent.js 하나다(lib/agent/device/page-agent.ts 를 그대로 쓴 것). 웹은 걸음 이름과 인자만 보낸다.
 * - 손님이 에이전트 차례에 화면을 만지면 곧바로 멈추고 "touched" 를 알린다. 그 뒤 화면을 바꾸는 걸음은 "paused" 로 거절한다.
 * - 비밀번호 · 인증번호 · 카드 · 주민번호 칸에는 넣지 않고(화면 스크립트가 거절), 그 칸의 값은 읽지 않는다.
 * - 숨기지 않는다: 브라우저 이름 · 지문을 바꾸지 않고, 쿠키 · 저장소를 읽지 않고, 사람 흉내를 내지 않고, 보안문자를 풀지 않는다.
 * - 열 수 있는 주소는 https(개발 빌드만 http://localhost). 사이트가 http 주소로 보내면 같은 주소의 https 로 연다(상한까지). 다른 앱은 손님 차례에만 연다. 로그인 상태는 이 휴대폰에만 남는다.
 * - 앱이 다시 켜져 페이지를 잃었으면, 다시 붙을 때 서버가 알려 준 마지막 주소(open 의 url)를 연다. 페이지가 있으면 그대로 둔다.
 * 빌드 확인: 이 저장소에는 안드로이드 앱 프로젝트(mobile/android)가 아직 없다 — npx cap add android 뒤에 붙는다.
 */
@CapacitorPlugin(name = "DeviceBrowser")
public class DeviceBrowserPlugin extends Plugin {
    private static final Set<String> PAGE_OPS = new HashSet<>(Arrays.asList("where", "read", "click", "type", "key", "scroll", "select"));
    private static final Set<String> MUTATING = new HashSet<>(Arrays.asList("goto", "click", "type", "key", "scroll", "select"));
    private static final int MAX_SHOT = 1_500_000;
    /** http → https 로 바꿔 연 횟수의 상한(한 페이지가 다 뜰 때까지) — 되돌이를 끊는다 */
    private static final int MAX_UPGRADES = 5;
    private static final String FAILED = "{\"ok\":false,\"why\":\"error\"}";

    private final Handler main = new Handler(Looper.getMainLooper());
    private WebView web;
    private boolean agentTurn = true;
    private boolean paused = false;
    private int upgrades = 0;
    private boolean visible = false;
    /** 웹 화면이 정한 자리(CSS px) */
    private double[] wanted;
    private String pageAgent;

    private boolean trustedCaller() {
        String raw = getBridge().getWebView().getUrl();
        if (raw == null) return false;
        Uri url = Uri.parse(raw);
        String host = url.getHost() == null ? "" : url.getHost().toLowerCase();
        if (isDebug() && "http".equals(url.getScheme()) && (host.equals("localhost") || host.equals("127.0.0.1"))) return true;
        return "https".equals(url.getScheme()) && (host.equals("oneulstart.com") || host.equals("www.oneulstart.com"));
    }

    private boolean isDebug() {
        return (getContext().getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0;
    }

    /** 맨 위 화면으로 열 수 있는 주소 — https · about:blank. 개발 빌드만 http://localhost */
    private boolean openable(Uri url) {
        if ("about:blank".equals(url.toString())) return true;
        if (url.getUserInfo() != null) return false;
        if ("https".equals(url.getScheme())) return true;
        String host = url.getHost() == null ? "" : url.getHost().toLowerCase();
        return isDebug() && "http".equals(url.getScheme()) && (host.equals("localhost") || host.equals("127.0.0.1"));
    }

    /** 사이트가 보낸 http 주소(이 컴퓨터 밖) — 같은 주소의 https. 아니면 null(http 그대로는 열지 않는다) */
    private Uri upgraded(Uri url) {
        if (!"http".equals(url.getScheme()) || url.getUserInfo() != null || url.getHost() == null) return null;
        Uri.Builder secure = url.buildUpon().scheme("https");
        if (url.getPort() == 80) secure.encodedAuthority(url.getHost());
        Uri out = secure.build();
        return openable(out) ? out : null;
    }

    /**
     * 다른 앱(간편인증 · 카카오톡 같은 로그인 승인 앱 · 전화)을 연다 — 손님 차례에만 부른다.
     * intent:// 는 그 앱을 열고, 앱이 없으면 사이트가 적어 둔 대신 갈 주소(browser_fallback_url, https 만)를 이 화면에서 열고, 그것도 없으면 그 앱의 스토어 쪽을 연다.
     * 다른 앱을 고르는 칸(component · selector)은 지운다 — 사이트가 이 앱 안의 화면을 직접 부르지 못하게
     */
    private void openOtherApp(WebView view, Uri url, String scheme) {
        Intent intent;
        try {
            intent = scheme.equals("intent") ? Intent.parseUri(url.toString(), Intent.URI_INTENT_SCHEME) : new Intent(Intent.ACTION_VIEW, url);
        } catch (Exception bad) {
            return;
        }
        intent.addCategory(Intent.CATEGORY_BROWSABLE);
        intent.setComponent(null);
        intent.setSelector(null);
        try {
            getActivity().startActivity(intent);
            return;
        } catch (Exception noApp) {
            // 열 앱이 없다 — 아래 대신 갈 곳으로
        }
        String fallback = intent.getStringExtra("browser_fallback_url");
        Uri back = fallback == null ? null : Uri.parse(fallback);
        if (back != null && openable(back) && !"about:blank".equals(back.toString())) { view.loadUrl(back.toString()); return; }
        String pkg = intent.getPackage();
        if (pkg == null || !pkg.matches("[A-Za-z0-9_.]{1,200}")) return;
        try {
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + pkg)));
        } catch (Exception noStore) {
            // 스토어 앱도 없다 — 더 하지 않는다
        }
    }

    /** 손님이 에이전트 차례에 화면을 만졌다(또는 [멈추기]) — 곧바로 멈추고 알린다. 한 차례에 한 번 */
    private void humanTakes() {
        if (!agentTurn || paused) return;
        paused = true;
        notifyListeners("touched", new JSObject());
    }

    private String pageAgent() {
        if (pageAgent != null) return pageAgent;
        try (InputStream in = getContext().getAssets().open("page-agent.js")) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int read;
            while ((read = in.read(buffer)) > 0) out.write(buffer, 0, read);
            pageAgent = out.toString(StandardCharsets.UTF_8.name()).trim();
        } catch (Exception error) {
            pageAgent = null;
        }
        return pageAgent;
    }

    private void layoutWeb() {
        if (web == null) return;
        WebView base = getBridge().getWebView();
        float density = base.getResources().getDisplayMetrics().density;
        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        if (wanted != null) {
            params = new FrameLayout.LayoutParams((int) Math.round(wanted[2] * density), (int) Math.round(wanted[3] * density));
            params.leftMargin = (int) Math.round(wanted[0] * density) + base.getLeft();
            params.topMargin = (int) Math.round(wanted[1] * density) + base.getTop();
        }
        web.setLayoutParams(params);
        web.setVisibility(visible ? View.VISIBLE : View.INVISIBLE);
    }

    @SuppressLint({"SetJavaScriptEnabled", "ClickableViewAccessibility"})
    private WebView makeWeb() {
        WebView base = getBridge().getWebView();
        if (!(base.getParent() instanceof ViewGroup)) return null;
        WebView view = new WebView(getContext());
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setSupportMultipleWindows(false);
        view.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                String scheme = url.getScheme() == null ? "" : url.getScheme().toLowerCase();
                if (scheme.equals("http") || scheme.equals("https") || scheme.equals("about")) {
                    if (!request.isForMainFrame() || openable(url)) return false;
                    // http 로 보냈다 — 같은 주소의 https 로(상한까지). 아니면 열지 않는다
                    Uri secure = upgraded(url);
                    if (secure != null && upgrades < MAX_UPGRADES) { upgrades++; view.loadUrl(secure.toString()); }
                    return true;
                }
                // 다른 앱(전화 · 간편인증 앱) — 손님 차례에만 연다
                if (!agentTurn || paused) openOtherApp(view, url, scheme);
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) { upgrades = 0; }
        });
        // 사이트의 알림창은 기본 모양 그대로 손님에게 — 뜨면 손님 차례로
        view.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onJsAlert(WebView view, String url, String message, android.webkit.JsResult result) { humanTakes(); return false; }
            @Override
            public boolean onJsConfirm(WebView view, String url, String message, android.webkit.JsResult result) { humanTakes(); return false; }
            @Override
            public boolean onJsPrompt(WebView view, String url, String message, String defaultValue, android.webkit.JsPromptResult result) { humanTakes(); return false; }
        });
        view.setOnTouchListener((v, event) -> {
            if (event.getActionMasked() == MotionEvent.ACTION_DOWN) humanTakes();
            return false;
        });
        ((ViewGroup) base.getParent()).addView(view);
        web = view;
        layoutWeb();
        view.loadUrl("about:blank");
        return view;
    }

    /** 걸음 뒤 화면이 자리 잡을 때까지 — 잠깐 기다린 뒤, 불러오는 중이면 끝날 때까지(상한까지) */
    private void settle(WebView view, long firstMs, long limitMs, Runnable done) {
        long started = System.currentTimeMillis();
        Runnable[] check = new Runnable[1];
        check[0] = () -> {
            if (view.getProgress() >= 100 || System.currentTimeMillis() - started > limitMs) { done.run(); return; }
            main.postDelayed(check[0], 150);
        };
        main.postDelayed(check[0], firstMs);
    }

    @PluginMethod
    public void open(PluginCall call) {
        String raw = call.getString("url");
        main.post(() -> {
            if (!trustedCaller()) { call.reject("not_allowed"); return; }
            // url: 다시 붙은 기기에 서버가 알려 준 마지막 주소 — 페이지가 없어 새로 만들 때만 연다(앱이 다시 켜져 화면을 잃었을 때). 있으면 그대로
            boolean fresh = web == null;
            WebView view = web != null ? web : makeWeb();
            if (view == null) { call.reject("no_view"); return; }
            if (fresh && raw != null) {
                Uri url = Uri.parse(raw);
                Uri target = openable(url) ? url : upgraded(url);
                if (target != null) view.loadUrl(target.toString());
            }
            float density = view.getResources().getDisplayMetrics().density;
            JSObject out = new JSObject();
            out.put("width", Math.round(view.getWidth() / density));
            out.put("height", Math.round(view.getHeight() / density));
            call.resolve(out);
        });
    }

    @PluginMethod
    public void navigate(PluginCall call) {
        String raw = call.getString("url", "");
        main.post(() -> {
            if (!trustedCaller() || web == null) { call.reject("closed"); return; }
            JSObject out = new JSObject();
            if (paused || !agentTurn) { out.put("paused", true); call.resolve(out); return; }
            Uri url = Uri.parse(raw);
            Uri target = openable(url) ? url : upgraded(url);
            if (target == null) { out.put("ok", false); out.put("why", "blocked"); call.resolve(out); return; }
            WebView view = web;
            upgrades = 0;
            view.loadUrl(target.toString());
            settle(view, 300, 30_000, () -> { out.put("ok", true); call.resolve(out); });
        });
    }

    @PluginMethod
    public void run(PluginCall call) {
        String op = call.getString("op", "");
        JSObject args = call.getObject("args", new JSObject());
        main.post(() -> {
            JSObject out = new JSObject();
            if (!PAGE_OPS.contains(op)) { out.put("result", "{\"ok\":false,\"why\":\"op\"}"); call.resolve(out); return; }
            String agent = pageAgent();
            if (!trustedCaller() || web == null || agent == null) { call.reject("closed"); return; }
            boolean changes = MUTATING.contains(op);
            if (changes && (paused || !agentTurn)) { out.put("paused", true); call.resolve(out); return; }
            WebView view = web;
            String script = "(" + agent + ")(" + JSONObject.quote(op) + "," + args.toString() + ")";
            view.evaluateJavascript(script, (value) -> {
                String text = FAILED;
                try { if (value != null && !value.equals("null")) text = new org.json.JSONTokener(value).nextValue().toString(); } catch (Exception ignored) { text = FAILED; }
                String answer = text;
                if (changes) settle(view, 350, 15_000, () -> { out.put("result", answer); call.resolve(out); });
                else { out.put("result", answer); call.resolve(out); }
            });
        });
    }

    @PluginMethod
    public void turn(PluginCall call) {
        String who = call.getString("who", "human");
        main.post(() -> {
            if (!trustedCaller()) { call.reject("not_allowed"); return; }
            agentTurn = "agent".equals(who);
            if (agentTurn) paused = false;
            call.resolve();
        });
    }

    @PluginMethod
    public void pause(PluginCall call) {
        main.post(() -> { humanTakes(); call.resolve(); });
    }

    @PluginMethod
    public void shot(PluginCall call) {
        main.post(() -> {
            if (!trustedCaller()) { call.reject("not_allowed"); return; }
            JSObject out = new JSObject();
            out.put("jpeg", "");
            if (web == null || web.getWidth() == 0 || web.getHeight() == 0) { call.resolve(out); return; }
            float scale = Math.min(1f, 480f * web.getResources().getDisplayMetrics().density / web.getWidth()) / web.getResources().getDisplayMetrics().density;
            Bitmap bitmap = Bitmap.createBitmap(Math.max(1, Math.round(web.getWidth() * scale)), Math.max(1, Math.round(web.getHeight() * scale)), Bitmap.Config.RGB_565);
            Canvas canvas = new Canvas(bitmap);
            canvas.scale(scale, scale);
            web.draw(canvas);
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            bitmap.compress(Bitmap.CompressFormat.JPEG, 60, bytes);
            String data = Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP);
            if (data.length() <= MAX_SHOT) out.put("jpeg", data);
            call.resolve(out);
        });
    }

    @PluginMethod
    public void show(PluginCall call) {
        double[] rect = { call.getDouble("x", 0.0), call.getDouble("y", 0.0), Math.max(0, call.getDouble("width", 0.0)), Math.max(0, call.getDouble("height", 0.0)) };
        main.post(() -> {
            if (!trustedCaller()) { call.reject("not_allowed"); return; }
            wanted = rect;
            visible = true;
            layoutWeb();
            call.resolve();
        });
    }

    @PluginMethod
    public void hide(PluginCall call) {
        main.post(() -> { visible = false; layoutWeb(); call.resolve(); });
    }

    @PluginMethod
    public void close(PluginCall call) {
        main.post(() -> {
            if (web != null) {
                web.stopLoading();
                if (web.getParent() instanceof ViewGroup) ((ViewGroup) web.getParent()).removeView(web);
                web.destroy();
                web = null;
            }
            agentTurn = true;
            paused = false;
            visible = false;
            call.resolve();
        });
    }
}
