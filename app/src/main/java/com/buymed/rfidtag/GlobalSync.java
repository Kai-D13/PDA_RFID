package com.buymed.rfidtag;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Rebuilds the local product -> tag table from Circa's GLOBAL tag configuration, so the table
 * packaged in the APK no longer has to be replaced by hand.
 *
 * Two steps, both read-only:
 *  1. the catalogue (ids + names, 100 a call) — only walked when the number of products on Circa
 *     differs from the last walk, because it is ~730 calls; it is how new products are found;
 *  2. the global tag type + RFID unit of every known id, {@link #BATCH} ids a call (~150 calls).
 * All or nothing: a failure leaves the table as it was. No Android in here, so it runs in tests.
 */
final class GlobalSync {
    /** Ids per tag call: ~1.2 MB of JSON, small enough to parse on a PDA. */
    static final int BATCH = 500;
    /** A catalogue that never ends is a server fault, not something to follow forever. */
    static final int MAX_PAGES = 5000;
    static final int ATTEMPTS = 3;

    interface Source {
        CircaClient.Reply<CircaClient.ProductPage> page(String cursor, boolean withTotal);
        CircaClient.Reply<List<CircaClient.TagConfig>> tags(List<Long> ids);
    }

    interface Monitor {
        /** {@code total} <= 0: not known yet. */
        void progress(String phase, int done, int total);
        boolean cancelled();
        /** Waits before a retry; false = interrupted, give up. */
        boolean pause(long ms);
    }

    static final class Result {
        boolean ok;
        boolean cancelled;
        /** The key may not read the catalogue or the tag configuration (HTTP 401 / 403). */
        boolean denied;
        boolean networkError;
        String error;
        Map<Long, Product> products;
        /** Products on Circa as counted by the catalogue; -1 when not read. */
        int remoteTotal = -1;
        boolean walked;
        /** Ids asked / answered by the tag list. */
        int asked, answered;
        int changed, added;
        int calls;

        /** "73.081 SP · 2.182 đổi loại tem / đơn vị · 687 SP mới". */
        String summary() {
            StringBuilder b = new StringBuilder();
            b.append(CircaClient.qty(products == null ? 0 : products.size())).append(" SP");
            b.append(" · ").append(changed == 0 ? "không SP nào đổi" : CircaClient.qty(changed) + " SP đổi loại tem / đơn vị");
            if (added > 0) b.append(" · ").append(CircaClient.qty(added)).append(" SP mới");
            if (answered < asked) b.append(" · ").append(CircaClient.qty(asked - answered)).append(" SP Circa không trả về (giữ như cũ)");
            return b.toString();
        }
    }

    private GlobalSync() {}

    /**
     * @param current    the table in use; not modified
     * @param knownTotal catalogue size at the last walk, -1 = never walked
     * @param forceWalk  walk the catalogue even when its size has not changed
     */
    static Result run(Source src, Map<Long, Product> current, int knownTotal, boolean forceWalk, Monitor m) {
        Result res = new Result();
        HashMap<Long, String> names = new HashMap<Long, String>();

        // ---- 1. catalogue: the first page also says how many products there are
        m.progress("Đang kiểm tra danh mục Circa", 0, 0);
        CircaClient.Reply<CircaClient.ProductPage> first = page(src, null, true, m, res);
        if (first == null) return res;
        res.remoteTotal = first.value.total;
        boolean walk = forceWalk || knownTotal < 0 || res.remoteTotal < 0 || res.remoteTotal != knownTotal;
        if (walk) {
            res.walked = true;
            CircaClient.ProductPage p = first.value;
            int pages = 0;
            while (true) {
                for (CircaClient.ProductHit h : p.items) names.put(h.productId, h.name == null ? "" : h.name);
                m.progress("Đang đọc danh mục Circa", names.size(), res.remoteTotal);
                if (p.next == null || p.items.isEmpty()) break;
                if (++pages >= MAX_PAGES) {
                    res.error = "Danh mục Circa không kết thúc sau " + MAX_PAGES + " trang.";
                    return res;
                }
                CircaClient.Reply<CircaClient.ProductPage> next = page(src, p.next, false, m, res);
                if (next == null) return res;
                p = next.value;
            }
        }

        // ---- 2. global tag configuration of every id, old and new
        ArrayList<Long> ids = new ArrayList<Long>(current.size() + 1024);
        ids.addAll(current.keySet());
        for (Long id : names.keySet()) {
            if (!current.containsKey(id)) ids.add(id);
        }
        Collections.sort(ids);
        res.asked = ids.size();
        HashMap<Long, Product> out = new HashMap<Long, Product>(Math.max(16, ids.size() * 4 / 3 + 16));
        out.putAll(current);
        HashMap<String, String> pool = new HashMap<String, String>();
        for (int from = 0; from < ids.size(); from += BATCH) {
            if (m.cancelled()) return cancel(res);
            List<Long> part = ids.subList(from, Math.min(ids.size(), from + BATCH));
            m.progress("Đang đọc cấu hình tem Global", from, ids.size());
            CircaClient.Reply<List<CircaClient.TagConfig>> r = null;
            for (int attempt = 1; ; attempt++) {
                res.calls++;
                r = src.tags(part);
                if (r.ok || !retryable(r) || attempt >= ATTEMPTS) break;
                if (!m.pause(2000L * attempt) || m.cancelled()) return cancel(res);
            }
            if (!r.ok) return fail(res, r);
            for (CircaClient.TagConfig c : r.value) {
                if (c.productId < 0) continue;
                res.answered++;
                Product old = current.get(c.productId);
                String walked = names.get(c.productId);
                String name = walked != null && !walked.isEmpty() ? walked : old != null ? old.name : "";
                Product now = new Product(c.productId, intern(pool, c.typeTag), intern(pool, c.unitName), name);
                if (old == null) res.added++;
                else if (!same(old.typeTag, now.typeTag) || !same(old.rfidUnit, now.rfidUnit)) res.changed++;
                out.put(c.productId, now);
            }
        }
        // A product new to the catalogue the tag list said nothing about is still worth its name.
        for (Map.Entry<Long, String> e : names.entrySet()) {
            if (!out.containsKey(e.getKey())) {
                out.put(e.getKey(), new Product(e.getKey(), null, null, e.getValue()));
                res.added++;
            } else if (!e.getValue().isEmpty()) {
                Product p = out.get(e.getKey());
                if (!e.getValue().equals(p.name)) out.put(e.getKey(), new Product(p.id, p.typeTag, p.rfidUnit, e.getValue()));
            }
        }
        m.progress("Đang đọc cấu hình tem Global", ids.size(), ids.size());
        res.products = out;
        res.ok = true;
        return res;
    }

    /** One catalogue page with retries; null (and {@code res} filled) when it could not be read. */
    private static CircaClient.Reply<CircaClient.ProductPage> page(Source src, String cursor, boolean total,
            Monitor m, Result res) {
        for (int attempt = 1; ; attempt++) {
            if (m.cancelled()) {
                cancel(res);
                return null;
            }
            res.calls++;
            CircaClient.Reply<CircaClient.ProductPage> r = src.page(cursor, total);
            if (r.ok) return r;
            if (!retryable(r) || attempt >= ATTEMPTS) {
                fail(res, r);
                return null;
            }
            if (!m.pause(2000L * attempt)) {
                cancel(res);
                return null;
            }
        }
    }

    private static boolean retryable(CircaClient.Reply<?> r) {
        return r.networkError || r.http >= 500 || r.http == 429;
    }

    private static Result fail(Result res, CircaClient.Reply<?> r) {
        res.ok = false;
        res.products = null;
        res.denied = r.http == 401 || r.http == 403;
        res.networkError = r.networkError;
        res.error = r.message != null ? r.message : "Circa lỗi HTTP " + r.http;
        return res;
    }

    private static Result cancel(Result res) {
        res.ok = false;
        res.products = null;
        res.cancelled = true;
        res.error = "Đã dừng đồng bộ.";
        return res;
    }

    private static boolean same(String a, String b) {
        return a == null ? b == null : a.equalsIgnoreCase(b);
    }

    private static String intern(Map<String, String> pool, String s) {
        if (s == null) return null;
        String hit = pool.get(s);
        if (hit != null) return hit;
        pool.put(s, s);
        return s;
    }
}
