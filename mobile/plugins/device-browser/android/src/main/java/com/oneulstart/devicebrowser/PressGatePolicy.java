package com.oneulstart.devicebrowser;

import java.net.URI;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.Charset;
import java.nio.charset.CharsetEncoder;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * 기기 안 브라우저의 누르기 관문 — 판정만 하는 순수 자바(안드로이드 화면 · 페이지와 무관). docs/device-press-gate.md
 *
 * 권한은 앱 쪽에 있다. 페이지 자바스크립트는 이 판정에 닿지 못한다(페이지가 쓴 표시 · 페이지 세계의 갈고리를 읽지 않는다).
 *   - 기본은 꺼짐(on=false). 꺼져 있거나 손님 차례면 모든 요청을 그대로 둔다.
 *   - 엔진 차례: 안드로이드 WebView 는 요청 몸통(POST body)을 앱에 보여 주지 않는다. 그래서 몸통을 보지 않고 정한다.
 *       맨 위 화면의 본문 있는 이동(신청서 보내기) → 막음
 *       다른 사이트로 가는 본문 있는 요청 → 막음
 *       손님 값이 화면에 들어간 뒤(values)의 본문 있는 요청 → 막음(그 사이트가 승인한 제출로 이미 받았으면 그 사이트만 풂)
 *       주소에 손님 값(그대로 · 퍼센트 · EUC-KR · 숫자만 · base64)이 든 요청 → 막음
 *   - 승인한 제출 하나: 앱이 손님이 승인한 그 칸 · 그 값의 바이트를 직접 만들고(body), 그 주소로 가는 맨 위 화면 POST 한 번만 REPLAY 로 바꾼다.
 *     페이지가 같은 주소로 다른 몸통을 보내려 해도 서버에는 승인한 바이트만 간다(PressGate 가 몸통을 갈아 끼운다).
 */
public final class PressGatePolicy {
    public enum Verdict { GO, DENY, REPLAY }

    /** 승인 카드에 올라간 제출 하나 — #674 SubmitSpec 과 같은 모양 + 문서 글자판(charset) */
    public static final class Spec {
        public final String method, action, enctype, charset;
        public final List<String[]> entries;

        public Spec(String method, String action, String enctype, String charset, List<String[]> entries) {
            this.method = method == null ? "" : method.toUpperCase(Locale.ROOT);
            this.action = action == null ? "" : action;
            this.enctype = enctype == null ? "" : enctype.toLowerCase(Locale.ROOT);
            this.charset = charset == null || charset.isEmpty() ? "UTF-8" : charset;
            this.entries = entries == null ? Collections.<String[]>emptyList() : Collections.unmodifiableList(new ArrayList<>(entries));
        }
    }

    /** 승인 뒤 이 시간 안에 앱이 보낸다(그보다 늦으면 다시 승인) */
    public static final long APPROVAL_MS = 15_000L;
    /** 승인한 제출 뒤 이만큼은 그 사이트로도 본문 있는 요청을 막는다 — 떠나는 화면의 비컨 · keepalive 가 승인한 것에 묻어가지 않게(에뮬레이터 punload) */
    public static final long SETTLE_MS = 3_000L;

    private boolean on = false;
    private boolean agent = false;
    private boolean allowHttpLocal = false;
    private final Set<String> values = new LinkedHashSet<>();
    private final Map<String, Long> delivered = new HashMap<>();
    private Spec approved;
    private String approvedGetUrl;
    private String approvedPage;
    private long approvedAt;
    private boolean consumed;

    /** 켜기 · 끄기 · 화면에 넣은 손님 값(작업 내내 쌓인다 — reset 으로만 지운다). allowHttpLocal 은 개발 빌드의 http://localhost · 127.0.0.1 만 */
    public synchronized void configure(boolean on, Collection<String> newValues, boolean allowHttpLocal) {
        this.on = on;
        this.allowHttpLocal = allowHttpLocal;
        if (newValues != null) for (String value : newValues) { String v = value == null ? "" : value.trim(); if (v.length() >= 2) values.add(v); }
        if (!on) clearApproval();
    }

    public synchronized void reset() { values.clear(); delivered.clear(); clearApproval(); }

    /** 엔진 차례인가(손님이 만지면 · 손님 차례면 false). 차례가 바뀌면 승인은 사라진다 */
    public synchronized void agentTurn(boolean agentTurn) {
        if (agentTurn != agent) clearApproval();
        agent = agentTurn;
    }

    public synchronized boolean armed() { return on && agent; }

    /** 승인한 제출로 그 사이트가 손님 값을 받았다 — 그 사이트로 가는 본문 있는 요청은 다시 연다(다른 사이트는 그대로 막음) */
    public synchronized void delivered(String site, long now) { if (site != null && !site.isEmpty()) delivered.put(site, now); }

    public synchronized Spec approvedSpec() { return approved; }

    public synchronized String approvedPage() { return approvedPage; }

    private void clearApproval() { approved = null; approvedGetUrl = null; approvedPage = null; consumed = false; approvedAt = 0; }

    /** 앱이 대신 보내지 않는 제출 — 이유 글(null 이면 보낼 수 있다). 손님이 누른다 */
    public synchronized String refuse(Spec spec, String pageUrl) {
        if (!on) return "off";
        if (!agent) return "turn";
        if (spec == null) return "spec";
        if (!spec.method.equals("POST") && !spec.method.equals("GET")) return "method";
        if (spec.method.equals("POST") && !spec.enctype.isEmpty() && !spec.enctype.equals("application/x-www-form-urlencoded")) return "enctype";
        URI action;
        try { action = new URI(spec.action); } catch (Exception error) { return "action"; }
        String scheme = action.getScheme() == null ? "" : action.getScheme().toLowerCase(Locale.ROOT);
        String host = action.getHost() == null ? "" : action.getHost().toLowerCase(Locale.ROOT);
        boolean local = host.equals("localhost") || host.equals("127.0.0.1");
        if (!scheme.equals("https") && !(allowHttpLocal && scheme.equals("http") && local)) return "scheme";
        if (action.getRawUserInfo() != null) return "action";
        if (!sameSite(site(spec.action), site(pageUrl))) return "cross_site";
        Charset charset;
        try { charset = Charset.forName(spec.charset); } catch (Exception error) { return "charset"; }
        CharsetEncoder encoder = charset.newEncoder();
        for (String[] entry : spec.entries) {
            if (entry == null || entry.length != 2 || entry[0] == null || entry[1] == null) return "entries";
            if (!encoder.canEncode(entry[0]) || !encoder.canEncode(entry[1])) return "charset";
        }
        return null;
    }

    /** 손님이 승인했다 — 그 제출 하나를 연다(APPROVAL_MS 안 · 한 번). GET 이면 앱이 열 주소를 돌려준다 */
    public synchronized String approve(Spec spec, String pageUrl, long now) {
        if (refuse(spec, pageUrl) != null) return null;
        approved = spec;
        approvedPage = pageUrl;
        approvedAt = now;
        consumed = false;
        approvedGetUrl = null;
        if (spec.method.equals("GET")) {
            String base = spec.action;
            int cut = base.indexOf('#'); if (cut >= 0) base = base.substring(0, cut);
            cut = base.indexOf('?'); if (cut >= 0) base = base.substring(0, cut);
            approvedGetUrl = base + "?" + encode(spec);
        }
        return approvedGetUrl;
    }

    /** 요청 하나 — GO 그대로 · DENY 보내지 않음 · REPLAY 앱이 승인한 바이트로 대신 보냄 */
    public synchronized Verdict decide(String method, String url, boolean mainFrame, String pageUrl, long now) {
        if (!on || !agent) return Verdict.GO;
        String verb = method == null ? "GET" : method.toUpperCase(Locale.ROOT);
        if (approved != null && !consumed && now - approvedAt <= APPROVAL_MS && mainFrame) {
            if (approved.method.equals("POST") && verb.equals("POST") && sameUrl(url, approved.action)) { consumed = true; return Verdict.REPLAY; }
            if (approved.method.equals("GET") && verb.equals("GET") && url != null && url.equals(approvedGetUrl)) { consumed = true; return Verdict.GO; }
        }
        if (carries(url, values)) return Verdict.DENY;
        if (verb.equals("GET") || verb.equals("HEAD") || verb.equals("OPTIONS")) return Verdict.GO;
        if (mainFrame) return Verdict.DENY;
        String to = site(url);
        if (!sameSite(to, site(pageUrl))) return Verdict.DENY;
        Long got = delivered.get(to);
        if (!values.isEmpty() && (got == null || now - got < SETTLE_MS)) return Verdict.DENY;
        return Verdict.GO;
    }

    /* ── 바이트 만들기 ── */

    /** application/x-www-form-urlencoded 몸통 — 브라우저와 같은 규칙(공백 +, *-._ 그대로, 나머지는 문서 글자판으로 %XX) */
    public static byte[] body(Spec spec) {
        try { return encode(spec).getBytes("US-ASCII"); } catch (Exception error) { return new byte[0]; }
    }

    private static String encode(Spec spec) {
        StringBuilder out = new StringBuilder();
        for (String[] entry : spec.entries) {
            if (out.length() > 0) out.append('&');
            try { out.append(URLEncoder.encode(entry[0], spec.charset)).append('=').append(URLEncoder.encode(entry[1], spec.charset)); }
            catch (Exception error) { return ""; }
        }
        return out.toString();
    }

    /* ── 주소 · 사이트 ── */

    /** 사이트 이름(호스트, 소문자) — 모르면 "" */
    public static String site(String url) {
        try { String host = new URI(url).getHost(); return host == null ? "" : host.toLowerCase(Locale.ROOT); } catch (Exception error) { return ""; }
    }

    /** 같은 사이트 — 같은 호스트이거나 한쪽이 다른 쪽의 하위 이름(www.a.kr · api.a.kr 은 a.kr 묶음). 공용 접미사 표는 쓰지 않는다(더 엄하게만) */
    static boolean sameSite(String a, String b) {
        if (a.isEmpty() || b.isEmpty()) return false;
        if (a.equals(b) || a.endsWith("." + b) || b.endsWith("." + a)) return true;
        String ra = registrable(a), rb = registrable(b);
        return !ra.isEmpty() && ra.equals(rb);
    }

    /** 마지막 두 마디(한국 2단계 도메인 co.kr · go.kr … 이면 세 마디). 숫자 주소는 통째로 */
    private static String registrable(String host) {
        if (host.matches("[0-9.]+") || !host.contains(".")) return host;
        String[] parts = host.split("\\.");
        int keep = 2;
        if (parts.length >= 3 && parts[parts.length - 1].length() == 2 && parts[parts.length - 2].matches("co|go|or|ne|re|pe|ac|hs|ms|es|sc|kg|mil|com|net|org|gov|edu")) keep = 3;
        if (parts.length < keep) return host;
        StringBuilder out = new StringBuilder();
        for (int i = parts.length - keep; i < parts.length; i++) { if (out.length() > 0) out.append('.'); out.append(parts[i]); }
        return out.toString();
    }

    private static boolean sameUrl(String a, String b) {
        try {
            URI x = new URI(a).normalize(), y = new URI(b).normalize();
            int px = x.getPort() == -1 ? ("https".equalsIgnoreCase(x.getScheme()) ? 443 : 80) : x.getPort();
            int py = y.getPort() == -1 ? ("https".equalsIgnoreCase(y.getScheme()) ? 443 : 80) : y.getPort();
            String qx = x.getRawQuery() == null ? "" : x.getRawQuery(), qy = y.getRawQuery() == null ? "" : y.getRawQuery();
            String pathX = x.getRawPath() == null || x.getRawPath().isEmpty() ? "/" : x.getRawPath();
            String pathY = y.getRawPath() == null || y.getRawPath().isEmpty() ? "/" : y.getRawPath();
            return String.valueOf(x.getScheme()).equalsIgnoreCase(String.valueOf(y.getScheme())) && String.valueOf(x.getHost()).equalsIgnoreCase(String.valueOf(y.getHost())) && px == py && pathX.equals(pathY) && qx.equals(qy);
        } catch (Exception error) { return false; }
    }

    /* ── 손님 값이 주소에 실렸나 ── */

    /** 주소에 손님 값이 든가 — 그대로 · 퍼센트(UTF-8 · EUC-KR, 대소문자) · 숫자만(구분자 . - 공백 빼고) · base64(보통 · 주소용, 끝 = 없이) */
    public static boolean carries(String url, Collection<String> values) {
        if (url == null || values == null || values.isEmpty()) return false;
        List<String> hay = new ArrayList<>();
        hay.add(url);
        hay.add(decode(url, "UTF-8"));
        hay.add(decode(url, "EUC-KR"));
        String digits = url.replaceAll("(?<=\\d)(?:[-. _]|%20|%2[dD]|%2[eE]|\\+)(?=\\d)", "");
        for (String value : values) {
            for (String h : hay) if (h.contains(value)) return true;
            String d = value.replaceAll("[^0-9]", "");
            if (d.length() >= 8 && d.length() * 2 >= value.replaceAll("\\s", "").length() && digits.contains(d)) return true;
            for (String b : base64(value)) if (url.contains(b)) return true;
        }
        return false;
    }

    private static String decode(String url, String charset) {
        try { return URLDecoder.decode(url.replace("+", "%2B"), charset); } catch (Exception error) { return url; }
    }

    private static List<String> base64(String value) {
        List<String> out = new ArrayList<>();
        try {
            byte[] bytes = value.getBytes("UTF-8");
            if (bytes.length < 4) return out;
            String plain = Base64.getEncoder().withoutPadding().encodeToString(bytes);
            out.add(plain);
            out.add(plain.replace('+', '-').replace('/', '_'));
            out.add(URLEncoder.encode(plain, "UTF-8"));
        } catch (Exception ignored) {
            // 없음
        }
        return out;
    }
}
