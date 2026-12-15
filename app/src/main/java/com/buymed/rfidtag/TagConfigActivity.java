package com.buymed.rfidtag;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * "Quản lý tem RFID": the PDA version of Circa admin's product tag page. Scan a carton or type a
 * product id / name, pick the RFID tag type and the unit the tag goes on, save. The scope is
 * the chain of the key ("Client n") or Global, the default of every chain.
 */
public class TagConfigActivity extends Activity {
    static final String EXTRA_PRODUCT_ID = "product_id";

    private RfidApp app;
    private Handler ui;
    private ExecutorService net;
    private EditText input;
    private TextView scopeClient, scopeGlobal, band, status, pidText, nameText, volumesText, currentText,
            typeThuong, typeGap, msg, undo, save;
    private LinearLayout results, editor, units;
    private boolean destroyed;
    private boolean keyboardShown;
    private BroadcastReceiver scanReceiver;
    private String lastText;
    private long lastAt;

    /** Scope being edited. */
    private boolean global;
    /** Product on screen, or -1. */
    private long pid = -1;
    private String name, volumes;
    /** Configuration as Circa has it (null while loading / after a failed load). */
    private CircaClient.TagConfig cfg;
    private String selType;
    private CircaClient.TagUnit selUnit;
    private boolean saving;
    /** Why the last save failed; stays on screen until something is picked again. */
    private String saveError;
    /** Bumped by every load / search, so a slow answer for something else is dropped. */
    private int generation;
    /** A failed load can be repeated by touching the status line. */
    private boolean canRetry;
    /** Same words as the web app (web/js/view.js NO_TAG_NOTE). */
    static final String NO_TAG_NOTE = "Sản phẩm này nằm trong danh sách không dán tem RFID. "
            + "App vẫn báo KHÔNG DÁN TEM dù cấu hình ở đây là gì.";

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(R.layout.activity_tag_config);
        app = (RfidApp) getApplication();
        ui = new Handler(Looper.getMainLooper());
        net = Executors.newSingleThreadExecutor();

        input = (EditText) findViewById(R.id.tc_input);
        scopeClient = (TextView) findViewById(R.id.tc_scope_client);
        scopeGlobal = (TextView) findViewById(R.id.tc_scope_global);
        band = (TextView) findViewById(R.id.tc_band);
        status = (TextView) findViewById(R.id.tc_status);
        results = (LinearLayout) findViewById(R.id.tc_results);
        editor = (LinearLayout) findViewById(R.id.tc_editor);
        units = (LinearLayout) findViewById(R.id.tc_units);
        pidText = (TextView) findViewById(R.id.tc_pid);
        nameText = (TextView) findViewById(R.id.tc_name);
        volumesText = (TextView) findViewById(R.id.tc_volumes);
        currentText = (TextView) findViewById(R.id.tc_current);
        typeThuong = (TextView) findViewById(R.id.tc_type_thuong);
        typeGap = (TextView) findViewById(R.id.tc_type_gap);
        msg = (TextView) findViewById(R.id.tc_msg);
        undo = (TextView) findViewById(R.id.tc_undo);
        save = (TextView) findViewById(R.id.tc_save);

        scopeClient.setText("CLIENT " + app.settings().circaClientId());
        // Like the admin page: the global configuration is only offered to the Circa chain itself.
        scopeGlobal.setVisibility(app.settings().circaClientId() == 1 ? View.VISIBLE : View.GONE);
        scopeClient.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { chooseScope(false); }
        });
        scopeGlobal.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { chooseScope(true); }
        });
        typeThuong.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { pickType("temthuong"); }
        });
        typeGap.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { pickType("temgap"); }
        });
        undo.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                if (cfg == null || saving) return;
                selType = cfg.typeTag;
                selUnit = cfg.selectedUnit();
                hideMsg();
                renderEditor();
            }
        });
        save.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { askSave(); }
        });
        status.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { if (canRetry && pid >= 0) load(); }
        });
        findViewById(R.id.tc_go).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { submitInput(); }
        });
        findViewById(R.id.tc_keyboard).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { toggleKeyboard(); }
        });

        if (Build.VERSION.SDK_INT >= 21) input.setShowSoftInputOnFocus(false);
        input.setOnEditorActionListener(new TextView.OnEditorActionListener() {
            @Override
            public boolean onEditorAction(TextView v, int actionId, KeyEvent event) {
                if (event != null && event.getAction() != KeyEvent.ACTION_DOWN) return true;
                submitInput();
                return true;
            }
        });
        input.setOnKeyListener(new View.OnKeyListener() {
            @Override
            public boolean onKey(View v, int keyCode, KeyEvent event) {
                if (keyCode == KeyEvent.KEYCODE_ENTER || keyCode == KeyEvent.KEYCODE_NUMPAD_ENTER
                        || keyCode == KeyEvent.KEYCODE_TAB) {
                    if (event.getAction() == KeyEvent.ACTION_DOWN) submitInput();
                    return true;
                }
                return false;
            }
        });

        renderScope();
        renderEditor();
        Settings s = app.settings();
        if (!s.online()) {
            showStatus("Đang tắt tra cứu online. Bật trong Cài đặt để xem và sửa cấu hình tem.", true, false);
        } else if (!s.hasCircaKey()) {
            showStatus("Chưa có khóa API Circa. Quét QR cài đặt ở màn chính hoặc nhập trong Cài đặt.", true, false);
        } else {
            showStatus("Quét mã QR trên thùng / hộp, hoặc bấm ABC để nhập product ID hay tên sản phẩm.", false, false);
            long start = getIntent().getLongExtra(EXTRA_PRODUCT_ID, -1);
            if (start >= 0) open(start, null, null);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        IntentFilter f = new IntentFilter();
        for (String a : MainActivity.SCAN_ACTIONS) f.addAction(a);
        String custom = app.settings().scanAction();
        if (!custom.isEmpty()) f.addAction(custom);
        final String customExtra = app.settings().scanExtra();
        scanReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                String text = MainActivity.extractScan(intent, customExtra);
                if (text != null) submit(text);
            }
        };
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(scanReceiver, f, Context.RECEIVER_EXPORTED);
        } else {
            registerReceiver(scanReceiver, f);
        }
        input.requestFocus();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (scanReceiver != null) {
            try { unregisterReceiver(scanReceiver); } catch (IllegalArgumentException ignored) {}
            scanReceiver = null;
        }
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        destroyed = true;
        net.shutdownNow();
    }

    @Override
    public void onBackPressed() {
        confirmDiscard(new Runnable() {
            @Override public void run() { finish(); }
        });
    }

    // ------------------------------------------------------------------ input

    private void submitInput() {
        String t = input.getText().toString();
        input.setText("");
        submit(t);
    }

    private void submit(final String raw) {
        String clean = QrParser.clean(raw);
        if (clean.isEmpty() || saving) return;
        long now = System.currentTimeMillis();
        // A wedge and a broadcast can both deliver the same scan.
        if (clean.equals(lastText) && now - lastAt < 800) return;
        lastText = clean;
        lastAt = now;
        confirmDiscard(new Runnable() {
            @Override public void run() { lookup(raw); }
        });
    }

    /** Product id -> open it; QR code -> resolve it; anything else -> search by name. */
    private void lookup(final String raw) {
        Settings s = app.settings();
        if (!s.online() || !s.hasCircaKey()) return;
        final QrParser.Parsed p = QrParser.parse(raw);
        if (p.kind == QrParser.EMPTY) return;
        if (p.kind == QrParser.CONFIG) {
            showStatus("Đây là QR cài đặt. Quét nó ở màn chính.", true, false);
            return;
        }
        if (p.kind == QrParser.PRODUCT_ID) {
            open(p.productId, null, null);
            return;
        }
        final String text = QrParser.clean(raw);
        final int gen = ++generation;
        clearProduct();
        showStatus("Đang tìm “" + text + "”…", false, false);
        final CircaClient.Auth auth = CircaClient.Auth.of(s);
        final boolean code = looksLikeCode(text);
        net.execute(new Runnable() {
            @Override public void run() {
                long found = -1;
                String foundName = null;
                if (code) {
                    try {
                        LookupResult r = app.resolver().resolve(raw);
                        if (r.status != LookupResult.ERROR && r.productId >= 0) {
                            found = r.productId;
                            foundName = r.productName;
                        }
                    } catch (RuntimeException ignored) {
                        // fall through to the search by name
                    }
                }
                CircaClient.Reply<List<CircaClient.ProductHit>> hits = null;
                if (found < 0) hits = CircaClient.searchProducts(auth, text);
                final long pidFound = found;
                final String nameFound = foundName;
                final CircaClient.Reply<List<CircaClient.ProductHit>> h = hits;
                ui.post(new Runnable() {
                    @Override public void run() {
                        if (destroyed || gen != generation) return;
                        if (pidFound >= 0) {
                            open(pidFound, nameFound, null);
                        } else if (!h.ok) {
                            showStatus(h.message, true, false);
                        } else if (h.value.isEmpty()) {
                            showStatus("Không tìm thấy sản phẩm nào cho “" + text + "”.", true, false);
                        } else if (h.value.size() == 1) {
                            CircaClient.ProductHit one = h.value.get(0);
                            open(one.productId, one.name, one.volumes);
                        } else {
                            showHits(h.value);
                        }
                    }
                });
            }
        });
    }

    /** A scanned code (no spaces, plain ASCII, has a digit) rather than a product name typed by hand. */
    static boolean looksLikeCode(String t) {
        if (t.length() < 8) return false;
        boolean digit = false;
        for (int i = 0; i < t.length(); i++) {
            char c = t.charAt(i);
            if (c <= ' ' || c > '~') return false;
            if (c >= '0' && c <= '9') digit = true;
        }
        return digit;
    }

    private void showHits(List<CircaClient.ProductHit> hits) {
        showStatus(hits.size() + " sản phẩm. Chạm để chọn:", false, false);
        results.removeAllViews();
        for (final CircaClient.ProductHit h : hits) {
            TextView t = new TextView(this);
            StringBuilder b = new StringBuilder().append(h.productId).append("  ·  ")
                    .append(h.name != null ? h.name : "");
            if (h.volumes != null) b.append("\n").append(h.volumes);
            t.setText(b);
            t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f);
            t.setTextColor(0xFF1F2937);
            t.setMinHeight(dp(52));
            t.setGravity(Gravity.CENTER_VERTICAL);
            t.setPadding(dp(12), dp(8), dp(12), dp(8));
            t.setBackgroundDrawable(tile(0xFFFFFFFF, 0xFFC9D3DF, 1));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            lp.bottomMargin = dp(6);
            t.setOnClickListener(new View.OnClickListener() {
                @Override public void onClick(View v) { open(h.productId, h.name, h.volumes); }
            });
            results.addView(t, lp);
        }
    }

    private void toggleKeyboard() {
        InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
        input.requestFocus();
        keyboardShown = !keyboardShown;
        if (Build.VERSION.SDK_INT >= 21) input.setShowSoftInputOnFocus(keyboardShown);
        if (keyboardShown) imm.showSoftInput(input, InputMethodManager.SHOW_IMPLICIT);
        else imm.hideSoftInputFromWindow(input.getWindowToken(), 0);
    }

    private void hideKeyboard() {
        if (!keyboardShown) return;
        keyboardShown = false;
        if (Build.VERSION.SDK_INT >= 21) input.setShowSoftInputOnFocus(false);
        InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
        imm.hideSoftInputFromWindow(input.getWindowToken(), 0);
    }

    // ------------------------------------------------------------------ loading

    private void clearProduct() {
        pid = -1;
        name = volumes = null;
        cfg = null;
        selType = null;
        selUnit = null;
        results.removeAllViews();
        hideMsg();
        renderEditor();
    }

    private void open(long productId, String knownName, String knownVolumes) {
        clearProduct();
        pid = productId;
        name = knownName;
        volumes = knownVolumes;
        hideKeyboard();
        load();
    }

    /** Reads the configuration of {@link #pid} in the current scope, and its name when not known yet. */
    private void load() {
        final int gen = ++generation;
        final long productId = pid;
        final boolean scope = global;
        final Settings s = app.settings();
        final CircaClient.Auth auth = CircaClient.Auth.of(s);
        final boolean needName = name == null || volumes == null;
        cfg = null;
        selType = null;
        selUnit = null;
        renderEditor();
        showStatus("Đang tải cấu hình của sản phẩm " + productId + "…", false, false);
        net.execute(new Runnable() {
            @Override public void run() {
                final CircaClient.Reply<CircaClient.TagConfig> reply = CircaClient.tagConfig(auth, productId, scope, false);
                String n = null, v = null;
                if (needName && reply.ok) {
                    Product local = app.repo().get(productId);
                    if (local != null && !local.name.isEmpty()) n = local.name;
                    if (s.hasStore()) {
                        CircaClient.Reply<CircaClient.Detail> d = CircaClient.detail(auth, productId);
                        if (d.ok) {
                            if (d.value.name != null) n = d.value.name;
                            v = d.value.volumes;
                        }
                    }
                }
                final String foundName = n, foundVolumes = v;
                ui.post(new Runnable() {
                    @Override public void run() {
                        if (destroyed || gen != generation) return;
                        if (!reply.ok) {
                            showStatus(reply.message + "\nChạm vào đây để thử lại.", true, true);
                            return;
                        }
                        if (name == null) name = foundName;
                        if (volumes == null) volumes = foundVolumes;
                        cfg = reply.value;
                        selType = cfg.typeTag;
                        selUnit = cfg.selectedUnit();
                        // On the list of products without a label: say so; saving stays possible.
                        showStatus(app.noTag().contains(productId) ? NO_TAG_NOTE : "", false, false);
                        renderEditor();
                    }
                });
            }
        });
    }

    // ------------------------------------------------------------------ editing

    private boolean dirty() {
        if (cfg == null) return false;
        boolean typeChanged = selType == null ? cfg.typeTag != null : !selType.equalsIgnoreCase(String.valueOf(cfg.typeTag));
        return typeChanged || !CircaClient.sameUnit(selUnit, cfg.selectedUnit());
    }

    private void pickType(String type) {
        if (cfg == null || saving) return;
        selType = type;
        hideMsg();
        renderEditor();
    }

    private void chooseScope(final boolean toGlobal) {
        if (toGlobal == global || saving) return;
        confirmDiscard(new Runnable() {
            @Override public void run() {
                global = toGlobal;
                renderScope();
                hideMsg();
                if (pid >= 0) load();
            }
        });
    }

    /** Runs {@code then} at once, or after the operator agrees to drop unsaved choices. */
    private void confirmDiscard(final Runnable then) {
        if (!dirty()) {
            then.run();
            return;
        }
        new AlertDialog.Builder(this)
                .setMessage("Thay đổi của sản phẩm " + pid + " chưa lưu. Bỏ thay đổi?")
                .setPositiveButton("Bỏ thay đổi", new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface d, int which) { then.run(); }
                })
                .setNegativeButton("Ở lại", null)
                .show();
    }

    private void askSave() {
        if (cfg == null || saving || !dirty() || selType == null || selUnit == null) return;
        if (!global) {
            doSave();
            return;
        }
        new AlertDialog.Builder(this)
                .setTitle("Lưu cấu hình GLOBAL?")
                .setMessage("Sản phẩm " + pid + ": " + CircaClient.tagLine(selType, selUnit.name)
                        + ".\nÁp dụng cho mọi chuỗi chưa có cấu hình riêng.")
                .setPositiveButton("Lưu Global", new DialogInterface.OnClickListener() {
                    @Override public void onClick(DialogInterface d, int which) { doSave(); }
                })
                .setNegativeButton("Hủy", null)
                .show();
    }

    private void doSave() {
        if (cfg == null || saving) return;
        saving = true;
        final int gen = generation;
        final long productId = pid;
        final boolean scope = global;
        final String type = selType;
        final CircaClient.TagUnit unit = selUnit;
        final CircaClient.TagConfig before = cfg;
        final CircaClient.Auth auth = CircaClient.Auth.of(app.settings());
        saveError = null;
        showMsg("Đang lưu…", 0xFFE3EDF9, 0xFF174F8C);
        renderEditor();
        net.execute(new Runnable() {
            @Override public void run() {
                CircaClient.Reply<CircaClient.TagConfig> got;
                try {
                    got = CircaClient.saveTagConfig(auth, productId, scope, type, unit);
                    if (got.ok) app.resolver().tagChanged(productId);
                } catch (RuntimeException e) {
                    // Never leave the screen stuck on "Đang lưu…" without saying why.
                    got = new CircaClient.Reply<CircaClient.TagConfig>();
                    got.message = "Lỗi trong app: " + e + ".";
                }
                final CircaClient.Reply<CircaClient.TagConfig> reply = got;
                ui.post(new Runnable() {
                    @Override public void run() {
                        if (destroyed) return;
                        saving = false;
                        if (gen != generation) return;
                        if (!reply.ok) {
                            saveError = "✗ CHƯA LƯU ĐƯỢC" + (reply.http > 0 ? " (HTTP " + reply.http + ")" : "") + ": "
                                    + reply.message + " Bấm LƯU để thử lại."
                                    + (reply.http == 401 || reply.http == 403
                                    ? " Khóa trên máy này: " + app.settings().circaKeyHint() : "");
                            renderEditor();
                            return;
                        }
                        CircaClient.TagConfig saved = reply.value;
                        // The answer normally carries the units; keep the old list if it does not.
                        if (saved.units.isEmpty()) {
                            for (CircaClient.TagUnit u : before.units) {
                                u.selected = CircaClient.sameUnit(u, unit);
                                saved.units.add(u);
                            }
                        }
                        cfg = saved;
                        selType = cfg.typeTag;
                        selUnit = cfg.selectedUnit();
                        showMsg("✓ Đã lưu " + (scope ? "Global" : "Client " + app.settings().circaClientId())
                                + " · " + CircaClient.tagLine(cfg.typeTag, cfg.unitLabel())
                                + ". Quét sản phẩm tiếp theo.", 0xFFE6F4EA, 0xFF187A34);
                        renderEditor();
                        input.requestFocus();
                    }
                });
            }
        });
    }

    // ------------------------------------------------------------------ rendering

    private void renderScope() {
        styleScope(scopeClient, !global, false);
        styleScope(scopeGlobal, global, true);
        if (global) {
            band.setText("Đang sửa GLOBAL — mặc định cho mọi chuỗi");
            band.setBackgroundColor(0xFF1F2937);
            band.setTextColor(0xFFFFFFFF);
        } else {
            band.setText("Đang sửa CLIENT " + app.settings().circaClientId() + " — chỉ chuỗi này");
            band.setBackgroundColor(0xFFFFEAD6);
            band.setTextColor(0xFF8A4300);
        }
    }

    private void styleScope(TextView t, boolean on, boolean dark) {
        int fill = !on ? 0xFFFFFFFF : dark ? 0xFF1F2937 : 0xFFFFEAD6;
        int stroke = !on ? 0xFFC9D3DF : dark ? 0xFF1F2937 : 0xFFD9730D;
        t.setBackgroundDrawable(tile(fill, stroke, on ? 2 : 1));
        t.setTextColor(!on ? 0xFF4B5563 : dark ? 0xFFFFFFFF : 0xFF8A4300);
    }

    private void renderEditor() {
        boolean has = cfg != null;
        editor.setVisibility(has ? View.VISIBLE : View.GONE);
        boolean canSave = has && !saving && dirty() && selType != null && selUnit != null;
        save.setEnabled(canSave);
        save.setAlpha(canSave ? 1f : 0.4f);
        boolean canUndo = has && !saving && dirty();
        undo.setEnabled(canUndo);
        undo.setAlpha(canUndo ? 1f : 0.4f);
        if (!has) return;

        pidText.setText("Product ID " + pid);
        nameText.setText(name != null ? name : "Sản phẩm " + pid);
        volumesText.setText(volumes != null ? "Quy cách: " + volumes : "");
        volumesText.setVisibility(volumes != null ? View.VISIBLE : View.GONE);
        String now = "Hiện tại: " + CircaClient.tagLine(cfg.typeTag, cfg.unitLabel());
        if (!global && cfg.hasTag() && cfg.fromGlobal()) now += "  (đang theo Global)";
        currentText.setText(now);

        styleType(typeThuong, "temthuong".equals(selType), 0xFFE6F4EA, 0xFF23843A);
        styleType(typeGap, "temgap".equals(selType), 0xFFFDEEDC, 0xFFD9730D);

        units.removeAllViews();
        if (cfg.units.isEmpty()) {
            TextView t = new TextView(this);
            t.setText("Sản phẩm chưa có đơn vị nào trên Circa để chọn.");
            t.setTextColor(0xFFB45309);
            t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
            t.setPadding(0, dp(8), 0, dp(8));
            units.addView(t);
        }
        for (final CircaClient.TagUnit u : cfg.units) {
            boolean on = CircaClient.sameUnit(u, selUnit);
            TextView t = new TextView(this);
            String note = CircaClient.unitNote(u, cfg.units);
            t.setText((on ? "●  " : "○  ") + u.name + (note.isEmpty() ? "" : "   ·   " + note));
            t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f);
            t.setMinHeight(dp(48));
            t.setGravity(Gravity.CENTER_VERTICAL);
            t.setPadding(dp(14), dp(6), dp(14), dp(6));
            t.setBackgroundDrawable(on ? tile(0xFFE3EDF9, 0xFF1F6FC5, 2) : tile(0xFFFFFFFF, 0xFFC9D3DF, 1));
            t.setTextColor(on ? 0xFF174F8C : 0xFF1F2937);
            t.setTypeface(null, on ? Typeface.BOLD : Typeface.NORMAL);
            t.setOnClickListener(new View.OnClickListener() {
                @Override public void onClick(View v) {
                    if (saving) return;
                    selUnit = u;
                    hideMsg();
                    renderEditor();
                }
            });
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            lp.topMargin = dp(6);
            units.addView(t, lp);
        }

        // What the next save changes; a save result stays until something is picked again.
        if (saveError != null) {
            // Must win over "Sẽ đổi": in the first build that line replaced the error at once,
            // so a refused save looked as if LƯU did nothing.
            showMsg(saveError, 0xFFFDE8E6, 0xFFB3261E);
        } else if (!saving && dirty()) {
            String change = CircaClient.changeSummary(cfg, selType, selUnit);
            String missing = selType == null ? "Chọn loại tem." : selUnit == null ? "Chọn đơn vị RFID." : null;
            showMsg(missing != null ? missing : "Sẽ đổi: " + change, 0xFFFFF4D6, 0xFF8A4300);
        }
    }

    private void styleType(TextView t, boolean on, int fill, int stroke) {
        t.setBackgroundDrawable(on ? tile(fill, stroke, 2) : tile(0xFFFFFFFF, 0xFFC9D3DF, 1));
        t.setTextColor(on ? stroke : 0xFF1F2937);
        t.setTypeface(null, on ? Typeface.BOLD : Typeface.NORMAL);
    }

    private GradientDrawable tile(int fill, int stroke, int strokeDp) {
        GradientDrawable g = new GradientDrawable();
        g.setCornerRadius(dp(8));
        g.setColor(fill);
        g.setStroke(dp(strokeDp), stroke);
        return g;
    }

    private void showStatus(String text, boolean bad, boolean retry) {
        canRetry = retry;
        status.setText(text == null ? "" : text);
        status.setTextColor(bad ? 0xFFB3261E : 0xFF4B5563);
        status.setVisibility(text == null || text.isEmpty() ? View.GONE : View.VISIBLE);
    }

    private void showMsg(String text, int fill, int color) {
        msg.setText(text);
        msg.setBackgroundColor(fill);
        msg.setTextColor(color);
        msg.setVisibility(View.VISIBLE);
    }

    private void hideMsg() {
        saveError = null;
        msg.setVisibility(View.GONE);
    }

    private int dp(float v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }
}
