package com.oneulstart.gateharness;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.graphics.Bitmap;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import com.oneulstart.devicebrowser.PressGate;
import com.oneulstart.devicebrowser.PressGatePolicy;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * 누르기 관문 에뮬레이터 시험 앱 — 부품과 같은 PressGate 를 WebView 에 똑같이 걸고(shouldInterceptRequest · 서비스 일꾼),
 * 시험 서버(이 Mac 127.0.0.1, adb reverse)가 준 줄(rows.json)마다: 화면 열기 → 걸음(엔진처럼 페이지 안 click · 앱 쪽 press) → 기다림 → 결과 알림.
 * 무엇이 서버에 닿았는지는 서버가 센다. 이 앱의 알림(done)은 WebView 를 거치지 않는다.
 */
public class HarnessActivity extends Activity {
    private final Handler main = new Handler(Looper.getMainLooper());
    private final PressGate gate = new PressGate();
    private final AtomicInteger held = new AtomicInteger();
    private final List<String> pressed = new ArrayList<>();
    private WebView web;
    private String base;
    private Runnable onFinished;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        base = getIntent().getStringExtra("base");
        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setSupportMultipleWindows(false);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) { return gate.intercept(request); }
            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) { gate.page(url); }
            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) { gate.page(url); }
            @Override
            public void onPageFinished(WebView view, String url) { Runnable r = onFinished; onFinished = null; if (r != null) main.postDelayed(r, 500); }
        });
        setContentView(web);
        gate.attach(web, new PressGate.Listener() {
            @Override public void held(String method, String path) { held.incrementAndGet(); }
            @Override public void replayed(int status) { synchronized (pressed) { pressed.add(String.valueOf(status)); } }
        }, "");
        new Thread(() -> {
            try {
                JSONArray rows = new JSONArray(get(base + "/rows.json"));
                main.post(() -> runRow(rows, 0));
            } catch (Exception error) {
                report("/finished?error=" + enc(String.valueOf(error)));
            }
        }).start();
    }

    private void runRow(JSONArray rows, int at) {
        if (at >= rows.length()) { report("/finished"); return; }
        JSONObject row = rows.optJSONObject(at);
        String id = row.optString("id");
        held.set(0);
        synchronized (pressed) { pressed.clear(); }
        gate.policy.reset();
        List<String> values = new ArrayList<>();
        JSONArray v = row.optJSONArray("values");
        for (int i = 0; v != null && i < v.length(); i++) values.add(v.optString(i));
        gate.policy.configure(row.optBoolean("on", true), values, true);
        gate.policy.agentTurn(row.optBoolean("agent", true));
        List<String> said = new ArrayList<>();
        onFinished = () -> step(row, row.optJSONArray("steps"), 0, said, () -> main.postDelayed(() -> {
            String url = web.getUrl();
            report("/done?id=" + enc(id) + "&url=" + enc(url == null ? "" : url) + "&held=" + held.get() + "&said=" + enc(String.join(" ", said)) + "&replayed=" + enc(String.join(",", pressed)));
            main.postDelayed(() -> runRow(rows, at + 1), 300);
        }, row.optInt("linger", 1500)));
        web.loadUrl(base + row.optString("path"));
    }

    private void step(JSONObject row, JSONArray steps, int at, List<String> said, Runnable done) {
        if (steps == null || at >= steps.length()) { done.run(); return; }
        JSONObject s = steps.optJSONObject(at);
        Runnable next = () -> main.postDelayed(() -> step(row, steps, at + 1, said, done), s.optInt("after", 400));
        switch (s.optString("do")) {
            // 엔진의 화면 스크립트와 같은 길 — 페이지 세계에서 .click()
            case "click": web.evaluateJavascript("(function(){var e=document.querySelector(" + JSONObject.quote(s.optString("sel")) + ");if(!e)return 'none';e.click();return 'ok'})()", (r) -> { said.add("click:" + r); next.run(); }); break;
            case "js": web.evaluateJavascript(s.optString("code"), (r) -> next.run()); break;
            case "human": gate.policy.agentTurn(false); next.run(); break;
            case "agent": gate.policy.agentTurn(true); next.run(); break;
            case "press": {
                JSONObject spec = s.optJSONObject("spec");
                List<String[]> entries = new ArrayList<>();
                JSONArray e = spec.optJSONArray("entries");
                for (int i = 0; e != null && i < e.length(); i++) { JSONArray p = e.optJSONArray(i); entries.add(new String[] { p.optString(0), p.optString(1) }); }
                String why = gate.press(new PressGatePolicy.Spec(spec.optString("method"), spec.optString("action"), spec.optString("enctype"), spec.optString("charset", "UTF-8"), entries));
                said.add("press:" + (why == null ? "ok" : why));
                next.run();
                break;
            }
            default: next.run();
        }
    }

    private void report(String path) { new Thread(() -> { try { get(base + path); } catch (Exception ignored) { /* 서버가 없으면 끝 */ } }).start(); }

    private static String enc(String s) { try { return URLEncoder.encode(s, "UTF-8"); } catch (Exception e) { return ""; } }

    private static String get(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(5000);
        c.setReadTimeout(10000);
        try (InputStream in = c.getInputStream()) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int n;
            while ((n = in.read(buffer)) > 0) out.write(buffer, 0, n);
            return out.toString("UTF-8");
        } finally { c.disconnect(); }
    }
}
