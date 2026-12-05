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
import android.webkit.WebResourceResponse;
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

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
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
 * - 열 수 있는 주소는 https(개발 빌드만 http://localhost). 다른 앱은 손님 차례에만 연다. 로그인 상태는 이 휴대폰에만 남는다.
 * - 누르기 관문(PressGate · docs/device-press-gate.md, 기본 꺼짐): 웹이 gate({on:true}) 를 부를 때만 선다. 엔진 차례에 본문 있는 요청을 앱 쪽에서 막고,
 *   손님이 승인한 제출 하나만 pressApproved 로 앱이 그 바이트를 직접 보낸다. 페이지 자바스크립트는 이 판정에 닿지 못한다.
 * 빌드 확인: 이 저장소에는 안드로이드 앱 프로젝트(mobile/android)가 아직 없다 — npx cap add android 뒤에 붙는다.
 */
@CapacitorPlugin(name = "DeviceBrowser")
public class DeviceBrowserPlugin extends Plugin {
    private static final Set<String> PAGE_OPS = new HashSet<>(Arrays.asList("where", "read", "click", "type", "key", "scroll", "select"));
    private static final Set<String> MUTATING = new HashSet<>(Arrays.asList("goto", "click", "type", "key", "scroll", "select"));
    private static final int MAX_SHOT = 1_500_000;
    private static final String FAILED = "{\"ok\":false,\"why\":\"error\"}";

    private final Handler main = new Handler(Looper.getMainLooper());
    private WebView web;
    private boolean agentTurn = true;
    private boolean paused = false;
    private boolean visible = false;
    /** 웹 화면이 정한 자리(CSS px) */
    private double[] wanted;
    private String pageAgent;
    /** 누르기 관문 — 기본 꺼짐(gate 메서드로만 켠다) */
    private final PressGate gate = new PressGate();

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

    /** 손님이 에이전트 차례에 화면을 만졌다(또는 [멈추기]) — 곧바로 멈추고 알린다. 한 차례에 한 번 */
    private void humanTakes() {
        if (!agentTurn || paused) return;
        paused = true;
        gate.policy.agentTurn(false);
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
            // 누르기 관문 — 모든 요청이 앱 쪽 판정을 지난다(꺼져 있으면 그대로)
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) { return gate.intercept(request); }
            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) { gate.page(url); }
            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) { gate.page(url); }
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                String scheme = url.getScheme() == null ? "" : url.getScheme().toLowerCase();
                if (scheme.equals("http") || scheme.equals("https") || scheme.equals("about")) return request.isForMainFrame() && !openable(url);
                // 다른 앱(전화 · 간편인증 앱) — 손님 차례에만 연다
                if (!agentTurn || paused) {
                    try {
                        Intent intent = scheme.equals("intent") ? Intent.parseUri(url.toString(), Intent.URI_INTENT_SCHEME) : new Intent(Intent.ACTION_VIEW, url);
                        intent.addCategory(Intent.CATEGORY_BROWSABLE);
                        intent.setComponent(null);
                        getActivity().startActivity(intent);
                    } catch (Exception ignored) {
                        // 열 앱이 없다
                    }
                }
                return true;
            }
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
        String appHost = base.getUrl() == null ? "" : Uri.parse(base.getUrl()).getHost();
        gate.attach(view, new PressGate.Listener() {
            @Override
            public void held(String method, String path) {
                JSObject data = new JSObject();
                data.put("method", method);
                data.put("path", path);
                main.post(() -> notifyListeners("held", data));
            }
            @Override
            public void replayed(int status) {
                JSObject data = new JSObject();
                data.put("status", status);
                main.post(() -> notifyListeners("pressed", data));
            }
        }, appHost);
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
        main.post(() -> {
            if (!trustedCaller()) { call.reject("not_allowed"); return; }
            WebView view = web != null ? web : makeWeb();
            if (view == null) { call.reject("no_view"); return; }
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
            if (!openable(url)) { out.put("ok", false); out.put("why", "blocked"); call.resolve(out); return; }
            WebView view = web;
            view.loadUrl(url.toString());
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
        main.post(() -> { agentTurn = "agent".equals(who); if (agentTurn) paused = false; gate.policy.agentTurn(agentTurn && !paused); call.resolve(); });
    }

    /**
     * 누르기 관문 켜기 · 끄기(기본 꺼짐) — on · values(화면에 넣은 손님 값, 작업 내내 쌓임) · reset.
     * 답 native=true 는 앱 쪽 관문이 선다는 뜻이다. 페이지가 보낸 '그물 있음'과 달리 앱 다리(우리 화면 출처)로만 온다.
     */
    @PluginMethod
    public void gate(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        boolean reset = Boolean.TRUE.equals(call.getBoolean("reset", false));
        List<String> values = new ArrayList<>();
        JSONArray raw = call.getArray("values", new com.getcapacitor.JSArray());
        for (int i = 0; i < raw.length(); i++) { String v = raw.optString(i, ""); if (!v.isEmpty()) values.add(v); }
        main.post(() -> {
            if (!trustedCaller()) { call.reject("not_allowed"); return; }
            if (reset) gate.policy.reset();
            gate.policy.configure(on, values, isDebug());
            gate.policy.agentTurn(agentTurn && !paused);
            JSObject out = new JSObject();
            out.put("native", true);
            out.put("on", on);
            call.resolve(out);
        });
    }

    /**
     * 손님이 승인한 제출 하나를 앱이 보낸다 — method · action · enctype · charset · entries([[이름, 값] …], 숨은 칸 포함).
     * 페이지 단추를 누르지 않는다. 앱이 만든 바이트만 서버로 간다(한 번 · 15초 안). 보낼 수 없으면 why(손님이 누른다).
     */
    @PluginMethod
    public void pressApproved(PluginCall call) {
        String method = call.getString("method", "POST");
        String action = call.getString("action", "");
        String enctype = call.getString("enctype", "");
        String charset = call.getString("charset", "UTF-8");
        List<String[]> entries = new ArrayList<>();
        JSONArray raw = call.getArray("entries", new com.getcapacitor.JSArray());
        for (int i = 0; i < raw.length(); i++) {
            JSONArray pair = raw.optJSONArray(i);
            if (pair == null || pair.length() != 2) { entries.add(null); continue; }
            entries.add(new String[] { pair.optString(0, ""), pair.optString(1, "") });
        }
        main.post(() -> {
            JSObject out = new JSObject();
            if (!trustedCaller() || web == null) { call.reject("closed"); return; }
            if (paused || !agentTurn) { out.put("paused", true); call.resolve(out); return; }
            String why = gate.press(new PressGatePolicy.Spec(method, action, enctype, charset, entries));
            if (why != null) { out.put("ok", false); out.put("why", why); call.resolve(out); return; }
            settle(web, 350, 30_000, () -> { out.put("ok", true); call.resolve(out); });
        });
    }

    @PluginMethod
    public void pause(PluginCall call) {
        main.post(() -> { humanTakes(); call.resolve(); });
    }

    @PluginMethod
    public void shot(PluginCall call) {
        main.post(() -> {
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
            gate.detach();
            agentTurn = true;
            paused = false;
            visible = false;
            call.resolve();
        });
    }
}
