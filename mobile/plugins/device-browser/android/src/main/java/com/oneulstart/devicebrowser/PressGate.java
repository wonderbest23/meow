package com.oneulstart.devicebrowser;

import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.HashSet;
import java.util.Arrays;

/**
 * 누르기 관문을 기기 안 브라우저의 실제 요청 길에 거는 쪽(안드로이드). 판정은 PressGatePolicy(순수 자바) — docs/device-press-gate.md
 *
 * - 창의 모든 요청(맨 위 화면 · 틀 · fetch · XHR · 비컨 · 그림 · 일꾼)은 WebViewClient.shouldInterceptRequest → intercept 를 지난다.
 *   서비스 일꾼의 요청은 ServiceWorkerController 의 가로채기로 같은 판정을 지난다(앱 화면 출처는 건드리지 않는다).
 * - 막을 때는 서버에 아무것도 보내지 않고 이 기기 안에서 '204 내용 없음'으로 답한다(맨 위 화면이면 지금 화면에 머문다).
 * - 승인한 제출: press 가 앱 쪽에서 WebView.postUrl 로 연다(페이지 단추를 누르지 않는다 — 페이지 스크립트가 돌지 않는다).
 *   그 주소로 가는 맨 위 화면 POST 한 번은(누가 시작했든) REPLAY — 앱이 승인한 바이트를 직접 보내고 답을 화면에 그대로 넘긴다.
 *   쿠키는 이 기기의 CookieManager 에서 같은 사이트로만 흐른다(우리 서버로 가지 않고 기록하지 않는다). 브라우저 이름은 그 WebView 가 보낸 그대로.
 * - 막지 못하는 것(웹소켓 · WebRTC · DNS 미리 찾기)은 문서 '믿을 수 없는 것'에 — 그 화면은 손님이 누른다.
 */
public final class PressGate {
    public interface Listener {
        /** 보내지 않고 막은 요청 하나(방법 · 경로만 — 값은 싣지 않는다) */
        void held(String method, String path);
        /** 승인한 제출을 앱이 보냈다(HTTP 번호, 실패면 -1) */
        void replayed(int status);
    }

    private static final Set<String> SKIP_HEADERS = new HashSet<>(Arrays.asList("content-length", "content-type", "cookie", "host", "connection", "accept-encoding", "transfer-encoding"));

    public final PressGatePolicy policy = new PressGatePolicy();
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile String pageUrl = "about:blank";
    private volatile String userAgent = "";
    private volatile WebView web;
    private volatile Listener listener;
    /** 서비스 일꾼 가로채기에서 건드리지 않는 출처(앱 화면 자신) */
    private volatile String appHost = "";

    public void attach(WebView view, Listener listener, String appHost) {
        this.web = view;
        this.listener = listener;
        this.appHost = appHost == null ? "" : appHost.toLowerCase(Locale.ROOT);
        this.userAgent = view.getSettings().getUserAgentString();
        try {
            ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) { return interceptWorker(request); }
            });
        } catch (Throwable ignored) {
            // 서비스 일꾼이 없는 WebView — 가로챌 것도 없다
        }
    }

    public void detach() {
        web = null;
        policy.configure(false, null, false);
        policy.reset();
    }

    /** 맨 위 화면 주소가 바뀌었다(onPageStarted · 기록 갱신) — 메인 스레드에서 */
    public void page(String url) { if (url != null) pageUrl = url; }

    public String pageUrl() { return pageUrl; }

    /** 창의 요청 하나 — 요청 스레드에서 불린다. null 이면 그대로 */
    public WebResourceResponse intercept(WebResourceRequest request) {
        String url = request.getUrl().toString();
        String method = request.getMethod() == null ? "GET" : request.getMethod();
        PressGatePolicy.Verdict verdict = policy.decide(method, url, request.isForMainFrame(), pageUrl, System.currentTimeMillis());
        if (verdict == PressGatePolicy.Verdict.GO) return null;
        if (verdict == PressGatePolicy.Verdict.REPLAY) return replay(request, url);
        held(method, request.getUrl());
        return empty();
    }

    /** 서비스 일꾼의 요청 — 앱 화면 출처는 그대로, 나머지는 같은 판정(맨 위 화면이 아님) */
    WebResourceResponse interceptWorker(WebResourceRequest request) {
        String host = request.getUrl().getHost() == null ? "" : request.getUrl().getHost().toLowerCase(Locale.ROOT);
        if (!appHost.isEmpty() && host.equals(appHost)) return null;
        String method = request.getMethod() == null ? "GET" : request.getMethod();
        PressGatePolicy.Verdict verdict = policy.decide(method, request.getUrl().toString(), false, pageUrl, System.currentTimeMillis());
        if (verdict == PressGatePolicy.Verdict.GO) return null;
        held(method, request.getUrl());
        return empty();
    }

    /**
     * 손님이 승인한 제출을 앱이 연다 — 메인 스레드에서. null 이면 열었다, 아니면 손님이 눌러야 하는 이유(PressGatePolicy.refuse).
     * POST 는 postUrl(앱이 만든 바이트), GET 은 승인한 주소 하나를 loadUrl. 어느 쪽이든 페이지 스크립트를 거치지 않는다.
     */
    public String press(PressGatePolicy.Spec spec) {
        WebView view = web;
        if (view == null) return "closed";
        String page = pageUrl;
        String why = policy.refuse(spec, page);
        if (why != null) return why;
        String getUrl = policy.approve(spec, page, System.currentTimeMillis());
        if ("GET".equals(spec.method)) view.loadUrl(getUrl);
        else view.postUrl(spec.action, PressGatePolicy.body(spec));
        return null;
    }

    private void held(String method, Uri url) {
        Listener l = listener;
        String path = url.getPath() == null ? "" : url.getPath();
        if (path.length() > 60) path = path.substring(0, 60);
        if (l != null) l.held(method.toUpperCase(Locale.ROOT), path);
    }

    private static WebResourceResponse empty() {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        return new WebResourceResponse("text/plain", "utf-8", 204, "No Content", headers, new ByteArrayInputStream(new byte[0]));
    }

    /** 승인한 제출 — 페이지가 무엇을 실었든 버리고, 앱이 승인한 바이트로 보낸다. 답은 그대로 화면으로(넘김이면 그 주소를 앱이 연다) */
    private WebResourceResponse replay(WebResourceRequest request, String url) {
        PressGatePolicy.Spec spec = policy.approvedSpec();
        String page = policy.approvedPage();
        Listener l = listener;
        if (spec == null) { held("POST", request.getUrl()); return empty(); }
        HttpURLConnection connection = null;
        try {
            byte[] body = PressGatePolicy.body(spec);
            connection = (HttpURLConnection) new URL(url).openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);
            connection.setConnectTimeout(15_000);
            connection.setReadTimeout(30_000);
            boolean referer = false, origin = false, agent = false;
            for (Map.Entry<String, String> header : request.getRequestHeaders().entrySet()) {
                String name = header.getKey().toLowerCase(Locale.ROOT);
                if (SKIP_HEADERS.contains(name)) continue;
                if (name.equals("referer")) referer = true;
                // 앱이 연 이동(postUrl)은 Origin 이 "null" — 그 신청서가 있던 화면의 출처로 바꾼다(진짜 제출이 싣는 값)
                if (name.equals("origin")) { if ("null".equals(header.getValue())) continue; origin = true; }
                if (name.equals("user-agent")) agent = true;
                connection.setRequestProperty(header.getKey(), header.getValue());
            }
            // 그 신청서가 있던 화면 — 브라우저가 진짜 제출에 싣는 것과 같은 값(사실 그대로)
            if (!referer && page != null && page.startsWith("http")) connection.setRequestProperty("Referer", page);
            if (!origin && page != null && page.startsWith("http")) connection.setRequestProperty("Origin", origin(page));
            if (!agent && !userAgent.isEmpty()) connection.setRequestProperty("User-Agent", userAgent);
            connection.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
            String cookie = CookieManager.getInstance().getCookie(url);
            if (cookie != null && !cookie.isEmpty()) connection.setRequestProperty("Cookie", cookie);
            connection.setFixedLengthStreamingMode(body.length);
            try (OutputStream out = connection.getOutputStream()) { out.write(body); }
            int status = connection.getResponseCode();
            List<String> setCookies = connection.getHeaderFields().get("Set-Cookie");
            if (setCookies != null) for (String c : setCookies) CookieManager.getInstance().setCookie(url, c);
            CookieManager.getInstance().flush();
            policy.delivered(PressGatePolicy.site(url), System.currentTimeMillis());
            if (l != null) l.replayed(status);
            String location = connection.getHeaderField("Location");
            if (status >= 300 && status < 400 && location != null) {
                String next = URI.create(url).resolve(location).toString();
                connection.disconnect();
                WebView view = web;
                main.post(() -> { if (view != null) view.loadUrl(next); });
                return empty();
            }
            InputStream stream = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
            if (stream == null) stream = new ByteArrayInputStream(new byte[0]);
            String type = connection.getContentType() == null ? "text/html" : connection.getContentType();
            String mime = type.split(";")[0].trim();
            String charset = null;
            for (String part : type.split(";")) { String p = part.trim(); if (p.toLowerCase(Locale.ROOT).startsWith("charset=")) charset = p.substring(8).replace("\"", ""); }
            Map<String, String> headers = new HashMap<>();
            for (Map.Entry<String, List<String>> header : connection.getHeaderFields().entrySet()) {
                if (header.getKey() == null || header.getValue() == null || header.getValue().isEmpty()) continue;
                String name = header.getKey().toLowerCase(Locale.ROOT);
                if (name.equals("set-cookie") || name.equals("content-length") || name.equals("content-encoding") || name.equals("transfer-encoding") || name.equals("content-type")) continue;
                headers.put(header.getKey(), header.getValue().get(0));
            }
            String reason = connection.getResponseMessage() == null || connection.getResponseMessage().isEmpty() ? "OK" : connection.getResponseMessage();
            return new WebResourceResponse(mime, charset, status, reason, headers, stream);
        } catch (Exception error) {
            if (connection != null) connection.disconnect();
            if (l != null) l.replayed(-1);
            return empty();
        }
    }

    private static String origin(String url) {
        try {
            URI u = new URI(url);
            return u.getScheme() + "://" + u.getHost() + (u.getPort() == -1 ? "" : ":" + u.getPort());
        } catch (Exception error) { return "null"; }
    }
}
