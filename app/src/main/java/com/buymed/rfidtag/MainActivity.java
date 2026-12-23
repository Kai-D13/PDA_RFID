package com.buymed.rfidtag;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.Editable;
import android.text.InputType;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.TextWatcher;
import android.text.style.ForegroundColorSpan;
import android.text.style.TypefaceSpan;
import android.util.TypedValue;
import android.view.KeyEvent;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.AdapterView;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Scan screen. Input arrives three ways, all ending in handleScan():
 *  - keyboard-wedge scanners typing into the field and pressing Enter (default on most PDAs)
 *  - broadcast-intent scanners (Urovo, iData, Newland, Zebra DataWedge, Honeywell...)
 *  - the camera button
 */
public class MainActivity extends Activity {
    static final int MAX_HISTORY = 200;

    /** Broadcast actions used by common PDA scanner services, plus our own for DataWedge etc. */
    static final String[] SCAN_ACTIONS = {
            "com.buymed.rfidtag.SCAN",
            "android.intent.ACTION_DECODE_DATA",            // Urovo
            "com.android.server.scannerservice.broadcast",  // iData, Kaicom
            "nlscan.action.SCANNER_RESULT",                 // Newland
            "scan.rcv.message",                             // Urovo (older), Seuic
            "com.scanner.broadcast",                        // Chainway, generic
            "com.honeywell.decode.intent.action.EDIT_DATA", // Honeywell data intent
    };
    static final String[] SCAN_EXTRAS = {
            "barcode_string", "scannerdata", "SCAN_BARCODE1", "data", "value", "barcode",
            "com.symbol.datawedge.data_string", "barcodeData", "decode_rslt", "scanResult", "barocode",
    };

    private RfidApp app;
    private EditText input;
    private TextView dataInfo, modeBadge, storeBar, resultTag, resultSub, productName, idQr, parentLine, lotLine, skuLine,
            stockMeta, nwMeta, warnText, moreHint, counters, updateBar;
    private View resultCard, productPanel, stockBox, historyBtn;
    /** "Theo lô": every lot of a product looked up by id (a scanned QR names its own lot). */
    private LinearLayout lotBox;
    private TextView findBtn;
    /** The field is on the number pad for one product-id lookup (TÌM ID). */
    private boolean findMode;
    private CharSequence scanHint;
    private StockHistoryDialog historyDialog;
    /** Stock history: one big answer, kept off {@link #net} so it never delays the stock of a scan. */
    private ExecutorService histNet;
    /** History; its header holds the tag card and product panel so everything below the input scrolls. */
    private ListView list;
    private HistoryAdapter adapter;
    private final ArrayList<LookupResult> history = new ArrayList<LookupResult>();
    private int cntThuong, cntGap, cntNone, cntOther;
    /** Scan resolution; kept apart from {@link #net} so a slow stock call never delays the tag type. */
    private ExecutorService exec;
    /** Stock + product details. */
    private ExecutorService net;
    /** Nextwaves tag count: several calls, so kept off {@link #net} to never delay the POS stock. */
    private ExecutorService nwNet;
    /** Parent QR of the scanned label: one quick Nextwaves call that must not wait behind the tag count. */
    private ExecutorService parentNet;
    private Handler ui;
    /** Result shown on the card/panel; null while a new scan is being looked up. Read by {@link #net}. */
    private volatile LookupResult current;
    private ScanDetailDialog popup;
    /** Result the open popup shows, or null. Read by {@link #net}. */
    private volatile LookupResult popupFor;
    private boolean destroyed;
    private boolean storePrompted;
    /** Resolver.tagEdits() when this screen was last in front; a save on the tag screen changes it. */
    private int seenTagEdits;
    private String shownStoreId;
    private Feedback feedback;
    private String lastText;
    private long lastAt;
    private boolean keyboardShown;
    private BroadcastReceiver scanReceiver;
    private BroadcastReceiver netReceiver;
    /**
     * How often this screen asks whether a daily job is due: the sync of the tag table, the list of
     * products without a label, the check for a newer APK.
     */
    static final long SYNC_CHECK_MS = 10 * 60 * 1000;
    private final Runnable syncListener = new Runnable() {
        @Override public void run() { if (!destroyed) refreshHeader(); }
    };
    /** A check for a newer APK ended. */
    private final Runnable updateListener = new Runnable() {
        @Override public void run() { if (!destroyed) refreshUpdateBar(); }
    };
    private final Runnable syncTick = new Runnable() {
        @Override public void run() {
            if (destroyed) return;
            app.sync().startIfDue();
            app.noTag().refreshIfDue();
            app.updates().checkIfDue();
            refreshUpdateBar();
            ui.removeCallbacks(this);
            ui.postDelayed(this, SYNC_CHECK_MS);
        }
    };

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        app = (RfidApp) getApplication();
        setContentView(R.layout.activity_main);
        ui = new Handler(Looper.getMainLooper());
        exec = Executors.newSingleThreadExecutor();
        net = Executors.newSingleThreadExecutor();
        nwNet = Executors.newSingleThreadExecutor();
        parentNet = Executors.newSingleThreadExecutor();
        histNet = Executors.newSingleThreadExecutor();
        feedback = new Feedback(this);

        input = (EditText) findViewById(R.id.input);
        dataInfo = (TextView) findViewById(R.id.data_info);
        modeBadge = (TextView) findViewById(R.id.mode_badge);
        storeBar = (TextView) findViewById(R.id.store_bar);
        updateBar = (TextView) findViewById(R.id.update_bar);
        updateBar.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { openUpdatePage(); }
        });
        list = (ListView) findViewById(R.id.history);
        // Header views are not children of the list until it lays out: look them up in the header.
        View header = getLayoutInflater().inflate(R.layout.main_header, list, false);
        list.addHeaderView(header, null, false);
        resultCard = header.findViewById(R.id.result_card);
        resultTag = (TextView) header.findViewById(R.id.result_tag);
        resultSub = (TextView) header.findViewById(R.id.result_sub);
        productPanel = header.findViewById(R.id.product_panel);
        stockBox = header.findViewById(R.id.stock_box);
        lotBox = (LinearLayout) header.findViewById(R.id.lot_box);
        historyBtn = header.findViewById(R.id.btn_history);
        historyBtn.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { if (current != null) openHistory(current); }
        });
        findBtn = (TextView) findViewById(R.id.btn_find);
        scanHint = input.getHint();
        findBtn.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { setFindMode(!findMode); }
        });
        productName = (TextView) header.findViewById(R.id.product_name);
        idQr = (TextView) header.findViewById(R.id.id_qr);
        parentLine = (TextView) header.findViewById(R.id.parent_line);
        lotLine = (TextView) header.findViewById(R.id.lot_line);
        skuLine = (TextView) header.findViewById(R.id.sku_line);
        stockMeta = (TextView) header.findViewById(R.id.stock_meta);
        nwMeta = (TextView) header.findViewById(R.id.nw_meta);
        warnText = (TextView) header.findViewById(R.id.warn_text);
        moreHint = (TextView) header.findViewById(R.id.more_hint);
        counters = (TextView) header.findViewById(R.id.counters);
        adapter = new HistoryAdapter(this, history);
        list.setAdapter(adapter);
        list.setOnItemClickListener(new AdapterView.OnItemClickListener() {
            @Override public void onItemClick(AdapterView<?> parent, View view, int position, long id) {
                int i = position - list.getHeaderViewsCount();
                if (i >= 0 && i < history.size()) openPopup(history.get(i));
            }
        });
        productPanel.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { if (current != null) openPopup(current); }
        });
        storeBar.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                Class<?> target = app.settings().hasCircaKey() ? StoreActivity.class : SettingsActivity.class;
                startActivity(new Intent(MainActivity.this, target));
            }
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
        input.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int a, int b, int c) {}
            @Override public void onTextChanged(CharSequence s, int a, int b, int c) {}
            @Override
            public void afterTextChanged(Editable s) {
                // Scanners that "type" a newline character instead of pressing Enter.
                for (int i = 0; i < s.length(); i++) {
                    char ch = s.charAt(i);
                    if (ch == '\n' || ch == '\r') {
                        ui.post(new Runnable() { @Override public void run() { submitInput(); } });
                        return;
                    }
                }
            }
        });

        // TRA and CAM were removed in v1.2 (operator request): scanners send Enter, and the
        // keyboard opened by ABC has a Go key. CameraScanActivity is kept but not reachable.
        click(R.id.btn_keyboard, new Runnable() { @Override public void run() { toggleKeyboard(); } });
        click(R.id.btn_tag_config, new Runnable() {
            @Override public void run() { openTagConfig(-1); }
        });
        click(R.id.btn_settings, new Runnable() {
            @Override public void run() { startActivity(new Intent(MainActivity.this, SettingsActivity.class)); }
        });
        header.findViewById(R.id.btn_clear).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                history.clear();
                cntThuong = cntGap = cntNone = cntOther = 0;
                adapter.notifyDataSetChanged();
                updateCounters();
            }
        });

        showIdle();
        updateCounters();
        waitForData();
    }

    private void click(int id, final Runnable action) {
        findViewById(id).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { action.run(); }
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        refreshHeader();
        registerScanner();
        registerNetworkWatch();
        input.requestFocus();
        promptStoreIfNeeded();
        app.sync().addListener(syncListener);
        app.updates().addListener(updateListener);
        refreshUpdateBar();
        // A PDA stays on this screen all day, so the check repeats; a few seconds' delay lets
        // the table finish loading on a cold start.
        ui.removeCallbacks(syncTick);
        ui.postDelayed(syncTick, 5000);
        // Back from "Chọn kho" with another store: the stock on screen belongs to the old one.
        String store = app.settings().storeId();
        if (shownStoreId != null && !shownStoreId.equals(store) && current != null && current.hasProduct()) {
            loadExtra(current, true);
        }
        shownStoreId = store;
        // Back from the tag screen after a save: the tag type on screen may be the old one.
        int edits = app.resolver().tagEdits();
        if (edits != seenTagEdits && current != null && current.hasProduct()) loadExtra(current, true);
        seenTagEdits = edits;
    }

    /** "Quản lý tem RFID", on product {@code productId} when it is >= 0. */
    private void openTagConfig(long productId) {
        if (historyDialog != null) historyDialog.dismiss();
        if (popup != null) popup.dismiss();
        Intent i = new Intent(this, TagConfigActivity.class);
        if (productId >= 0) i.putExtra(TagConfigActivity.EXTRA_PRODUCT_ID, productId);
        startActivity(i);
    }

    /** New flow: open the app -> pick the Circa store once -> scan. Asked once per screen. */
    private void promptStoreIfNeeded() {
        Settings s = app.settings();
        if (!storePrompted && s.hasCircaKey() && !s.hasStore()) {
            storePrompted = true;
            startActivity(new Intent(this, StoreActivity.class));
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        app.sync().removeListener(syncListener);
        app.updates().removeListener(updateListener);
        ui.removeCallbacks(syncTick);
        if (scanReceiver != null) {
            try { unregisterReceiver(scanReceiver); } catch (IllegalArgumentException ignored) {}
            scanReceiver = null;
        }
        if (netReceiver != null) {
            try { unregisterReceiver(netReceiver); } catch (IllegalArgumentException ignored) {}
            netReceiver = null;
        }
    }

    /** Keeps the ONLINE badge honest when Wi-Fi / mobile data goes on or off. */
    private void registerNetworkWatch() {
        netReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) { refreshHeader(); }
        };
        IntentFilter f = new IntentFilter(ConnectivityManager.CONNECTIVITY_ACTION);
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(netReceiver, f, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(netReceiver, f);
        }
    }

    private boolean hasNetwork() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            NetworkInfo ni = cm == null ? null : cm.getActiveNetworkInfo();
            return ni != null && ni.isConnected();
        } catch (SecurityException e) {
            return true; // cannot tell; do not claim we are offline
        }
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        // A lookup may still finish after this; show()/loadExtra() check the flag.
        destroyed = true;
        if (historyDialog != null) historyDialog.dismiss();
        if (popup != null) popup.dismiss();
        exec.shutdownNow();
        net.shutdownNow();
        nwNet.shutdownNow();
        parentNet.shutdownNow();
        histNet.shutdownNow();
        feedback.release();
    }

    // ------------------------------------------------------------------ input

    private void submitInput() {
        String t = input.getText().toString();
        input.setText("");
        handleScan(t);
    }

    /**
     * TÌM ID: number pad + "Nhập product ID" for one lookup, then back to scanning. While it is on,
     * a wedge scanner could only type digits into the field, so it never outlives one lookup.
     */
    private void setFindMode(boolean on) {
        if (on == findMode) return;
        findMode = on;
        InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
        input.setText("");
        input.setInputType(on ? InputType.TYPE_CLASS_NUMBER
                : InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
                | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD);
        input.setHint(on ? "Nhập product ID" : scanHint);
        findBtn.setText(on ? "HỦY" : "TÌM ID");
        input.requestFocus();
        keyboardShown = on;
        if (Build.VERSION.SDK_INT >= 21) input.setShowSoftInputOnFocus(on);
        if (on) {
            // The keyboard must be rebuilt for the new input type before it is shown.
            imm.restartInput(input);
            imm.showSoftInput(input, InputMethodManager.SHOW_IMPLICIT);
        } else {
            imm.hideSoftInputFromWindow(input.getWindowToken(), 0);
        }
    }

    private void toggleKeyboard() {
        if (findMode) {
            setFindMode(false);
            return;
        }
        InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
        input.requestFocus();
        keyboardShown = !keyboardShown;
        if (Build.VERSION.SDK_INT >= 21) input.setShowSoftInputOnFocus(keyboardShown);
        if (keyboardShown) imm.showSoftInput(input, InputMethodManager.SHOW_IMPLICIT);
        else imm.hideSoftInputFromWindow(input.getWindowToken(), 0);
    }

    private void registerScanner() {
        IntentFilter f = new IntentFilter();
        for (String a : SCAN_ACTIONS) f.addAction(a);
        final String custom = app.settings().scanAction();
        if (!custom.isEmpty()) f.addAction(custom);
        final String customExtra = app.settings().scanExtra();
        scanReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                String text = extractScan(intent, customExtra);
                if (text != null) handleScan(text);
            }
        };
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(scanReceiver, f, Context.RECEIVER_EXPORTED);
        } else {
            registerReceiver(scanReceiver, f);
        }
    }

    static String extractScan(Intent intent, String customExtra) {
        Bundle b = intent.getExtras();
        if (b == null) return null;
        if (!customExtra.isEmpty()) {
            String s = asText(b.get(customExtra));
            if (s != null) return s;
        }
        for (String k : SCAN_EXTRAS) {
            String s = asText(b.get(k));
            if (s != null) return s;
        }
        return null;
    }

    private static String asText(Object o) {
        if (o instanceof String) return ((String) o).isEmpty() ? null : (String) o;
        if (o instanceof byte[]) return new String((byte[]) o, ProductStore.UTF8);
        if (o instanceof CharSequence) return o.toString();
        return null;
    }

    // ------------------------------------------------------------------ lookup

    private void handleScan(final String raw) {
        String clean = QrParser.clean(raw);
        if (clean.isEmpty()) return;
        long now = System.currentTimeMillis();
        // A wedge and a broadcast can both deliver the same scan.
        if (clean.equals(lastText) && now - lastAt < 800) return;
        lastText = clean;
        lastAt = now;

        // The QR of the download page (printed for updating PDAs): open the page, nothing to look up.
        if (app.updates().isUpdateLink(clean)) {
            openUpdatePage();
            return;
        }

        // A broadcast scanner keeps working while the popup is open; the new scan wins.
        if (historyDialog != null) historyDialog.dismiss();
        if (popup != null) popup.dismiss();
        // One lookup per TÌM ID; a scan arriving meanwhile also ends it.
        setFindMode(false);
        showBusy(clean);
        exec.execute(new Runnable() {
            @Override
            public void run() {
                LookupResult r;
                try {
                    r = app.resolver().resolve(raw);
                } catch (RuntimeException e) {
                    r = new LookupResult();
                    r.status = LookupResult.ERROR;
                    r.input = raw;
                    r.error = "Lỗi xử lý: " + e;
                }
                final LookupResult result = r;
                ui.post(new Runnable() { @Override public void run() { if (!destroyed) show(result); } });
            }
        });
    }

    private void waitForData() {
        exec.execute(new Runnable() {
            @Override public void run() {
                app.repo().awaitReady(60000);
                ui.post(new Runnable() { @Override public void run() { refreshHeader(); } });
            }
        });
    }

    // ------------------------------------------------------------------ rendering

    private void refreshHeader() {
        ProductRepository repo = app.repo();
        if (!repo.isReady()) {
            dataInfo.setText("Đang tải dữ liệu…");
        } else if (repo.loadError() != null) {
            dataInfo.setText(repo.loadError());
        } else {
            String sync = app.sync().progress();
            dataInfo.setText(String.format(Locale.US, "%,d", repo.size()).replace(',', '.') + " SP · "
                    + (sync.isEmpty() ? repo.shortSourceLabel() : syncShort(sync)));
        }
        Settings s = app.settings();
        if (s.canCallApi() && !hasNetwork()) {
            tint(modeBadge, 0xFFB3261E);
            modeBadge.setText("MẤT MẠNG");
        } else if (s.canCallApi()) {
            tint(modeBadge, 0xFF187A34);
            modeBadge.setText("ONLINE");
        } else {
            tint(modeBadge, 0xFF6B7780);
            modeBadge.setText("OFFLINE");
        }
        if (!s.hasCircaKey()) {
            storeBar.setText("⚠ Chưa có khóa API Circa — chạm để cài đặt");
        } else if (!s.hasStore()) {
            storeBar.setText("⚠ Chưa chọn kho — chạm để chọn  ›");
        } else {
            storeBar.setText("Kho: " + s.storeLabel() + "  ›");
        }
    }

    /** "Đang đọc cấu hình tem Global 35%" -> "đồng bộ 35%": the header has one short line. */
    static String syncShort(String progress) {
        int sp = progress.lastIndexOf(' ');
        boolean percent = sp >= 0 && progress.endsWith("%");
        return "đồng bộ" + (percent ? progress.substring(sp) : "…");
    }

    private static void tint(View v, int color) {
        ((GradientDrawable) v.getBackground().mutate()).setColor(color);
    }

    private void setCard(int color, String tag, String sub, boolean subBold) {
        tint(resultCard, color);
        resultTag.setText(tag);
        resultSub.setText(sub);
        resultSub.setVisibility(sub == null || sub.isEmpty() ? View.GONE : View.VISIBLE);
        resultSub.setTypeface(null, subBold ? Typeface.BOLD : Typeface.NORMAL);
        resultSub.setTextSize(TypedValue.COMPLEX_UNIT_SP, subBold ? 14 : 13);
    }

    private void showIdle() {
        setCard(0xFF1F5FA8, "SẴN SÀNG", "Quét mã QR trên thùng / hộp, hoặc nhập product ID", false);
        productPanel.setVisibility(View.GONE);
    }

    private void showBusy(String text) {
        setCard(0xFF4B5563, "ĐANG TRA…", text, false);
        // The panel still shows the previous product; do not let a tap open it as if it were this scan.
        current = null;
        // The operator may have scrolled down the history: bring the tag card back into view.
        list.setSelection(0);
    }

    private void show(LookupResult r) {
        // A new result replaces whatever popup was open (e.g. one opened while "ĐANG TRA…").
        if (historyDialog != null) historyDialog.dismiss();
        if (popup != null) popup.dismiss();
        refreshHeader();
        showCard(r);
        current = r;
        renderPanel(r);

        if (r.status == LookupResult.TEM_THUONG) cntThuong++;
        else if (r.status == LookupResult.TEM_GAP) cntGap++;
        else if (r.status == LookupResult.NO_TAG) cntNone++;
        else if (r.status != LookupResult.CONFIG) cntOther++;
        history.add(0, r);
        while (history.size() > MAX_HISTORY) history.remove(history.size() - 1);
        adapter.notifyDataSetChanged();
        list.setSelection(0);
        updateCounters();
        feedback.play(r, app.settings());
        input.requestFocus();

        if (r.hasProduct()) loadExtra(r, false);
        loadParent(r, false);
        if (r.status == LookupResult.CONFIG) {
            // A settings QR may have brought a Circa key; continue with picking the store.
            storePrompted = false;
            promptStoreIfNeeded();
        }
    }

    /** The coloured card: tag type and the unit the tag goes on, or the error. */
    private void showCard(LookupResult r) {
        if (r.status == LookupResult.ERROR) {
            setCard(r.color(), r.headline(), r.error, false);
        } else if (r.status == LookupResult.CONFIG) {
            setCard(r.color(), r.headline(), r.source, false);
        } else if (r.status == LookupResult.NO_TAG) {
            setCard(r.color(), r.headline(), LookupResult.NO_TAG_SUB, false);
        } else {
            setCard(r.color(), r.headline(),
                    r.rfidUnit != null ? "Dán tem trên: " + r.rfidUnit.toUpperCase(Locale.ROOT) : "", true);
        }
    }

    /** The white panel under the tag card: product, IDs, QR / lot, stock, source, warning. */
    private void renderPanel(LookupResult r) {
        if (r.status == LookupResult.CONFIG) {
            productPanel.setVisibility(View.GONE);
            return;
        }
        productPanel.setVisibility(View.VISIBLE);
        String name = r.displayName();
        productName.setText(name != null ? name : r.status == LookupResult.ERROR ? "Không tra được mã" : r.headline());

        // Order asked for on the PDA: ID + QR, then lot + expiry, then SKU, then both stocks.
        SpannableStringBuilder line = new SpannableStringBuilder();
        if (r.productId >= 0) field(line, "ID:", String.valueOf(r.productId), false);
        if (r.code != null) field(line, "QR:", r.code, true);
        else if (r.input != null && r.productId < 0) field(line, "Đầu vào:", r.input, true);
        showLine(idQr, line);
        // The QR the label was printed from: what maps its UID to an EPC.
        line = new SpannableStringBuilder();
        String parent = r.code != null ? r.parentSummary() : null;
        if (r.parentQr != null) {
            field(line, "Parent QR:", parent, true);
        } else if (parent != null) {
            line.append("Parent QR:").append('\u00A0').append(parent);
        }
        showLine(parentLine, line);
        line = new SpannableStringBuilder();
        field(line, "Lô:", r.lot, false);
        field(line, "HSD:", r.expiry, false);
        showLine(lotLine, line);
        line = new SpannableStringBuilder();
        field(line, "SKU:", r.sku, false);
        showLine(skuLine, line);

        String stock = r.hasProduct() ? r.stockSummary() : null;
        if (stock != null) {
            boolean bad = r.stock == null && !r.stockLoading;
            // A failed refresh keeps the last numbers of the same store; say they are not fresh.
            boolean stale = r.stock != null && !r.stockLoading && r.stockError != null;
            // Lost stock is not in the number; say it is there so a count against Circa still adds up.
            String lost = CircaClient.missingNote(r.stock);
            stockMeta.setText("Tồn POS: " + stock + (lost != null ? " · " + lost : "")
                    + (stale ? "  (chưa làm mới được, số lúc " + DateFmt.time(r.stock.fetchedAt) + ")" : ""));
            stockMeta.setTextColor(bad ? 0xFFB3261E : stale ? 0xFFB45309 : 0xFF1F2937);
            stockMeta.setVisibility(View.VISIBLE);
        } else {
            stockMeta.setVisibility(View.GONE);
        }

        String nw = r.hasProduct() ? r.nwSummary() : null;
        if (nw != null) {
            boolean stale = r.nw != null && !r.nwLoading && r.nwError != null;
            boolean setup = r.nw == null && !r.nwLoading && r.nwSetup;
            boolean bad = r.nw == null && !r.nwLoading && !r.nwSetup;
            nwMeta.setText("Tồn NW: " + nw
                    + (stale ? "  (chưa làm mới được, số lúc " + DateFmt.time(r.nw.fetchedAt) + ")" : ""));
            nwMeta.setTextColor(bad ? 0xFFB3261E : stale ? 0xFFB45309 : setup ? 0xFF6B7280 : 0xFF1F2937);
            nwMeta.setTypeface(null, setup ? Typeface.NORMAL : Typeface.BOLD);
            nwMeta.setVisibility(View.VISIBLE);
        } else {
            nwMeta.setVisibility(View.GONE);
        }

        // The error itself is on the card; the panel only repeats warnings.
        if (r.warning != null) {
            warnText.setText("⚠ " + r.warning);
            warnText.setVisibility(View.VISIBLE);
        } else {
            warnText.setVisibility(View.GONE);
        }
        renderLots(r);
        historyBtn.setVisibility(r.hasProduct() ? View.VISIBLE : View.GONE);
        moreHint.setVisibility(r.hasProduct() ? View.VISIBLE : View.GONE);
        // No product (lookup error): no stock lines, so no empty tinted box either.
        boolean anyStock = stockMeta.getVisibility() == View.VISIBLE || nwMeta.getVisibility() == View.VISIBLE;
        stockBox.setVisibility(anyStock ? View.VISIBLE : View.GONE);
    }

    /** Lots listed on the panel before "… còn n lô"; the popup has them all. */
    static final int MAX_PANEL_LOTS = 10;

    /**
     * "Theo lô (n)" under the stock box for a product-id lookup: lot · expiry, SKU · location and
     * the quantity, nearest expiry first. A scanned QR keeps its single Lô / HSD line instead.
     */
    private void renderLots(LookupResult r) {
        lotBox.removeAllViews();
        java.util.List<CircaClient.LotRow> rows = r.byProductId && r.hasProduct() && r.stock != null
                ? CircaClient.lotRows(r.stock) : null;
        if (rows == null || rows.isEmpty()) {
            lotBox.setVisibility(View.GONE);
            return;
        }
        lotBox.setVisibility(View.VISIBLE);
        String unit = r.stock.baseUnit != null ? " " + r.stock.baseUnit : "";
        lotBox.addView(lotText("THEO LÔ (" + rows.size() + ")", 12, true, 0xFF4B5563));
        for (int i = 0; i < rows.size() && i < MAX_PANEL_LOTS; i++) {
            CircaClient.LotRow row = rows.get(i);
            LinearLayout line = new LinearLayout(this);
            line.setOrientation(LinearLayout.HORIZONTAL);
            line.setBaselineAligned(false);
            line.setGravity(android.view.Gravity.CENTER_VERTICAL);
            line.setPadding(0, dp(4), 0, dp(4));
            LinearLayout left = new LinearLayout(this);
            left.setOrientation(LinearLayout.VERTICAL);
            String head = "Lô " + (row.lot != null ? row.lot : "?") + (row.expiry != null ? " · HSD " + row.expiry : "");
            left.addView(lotText(head, 14.5f, true, 0xFF111827));
            String where = (row.sku != null ? row.sku : "") + (row.sku != null && row.location != null ? " · " : "")
                    + (row.location != null ? row.location : "");
            if (!where.isEmpty()) left.addView(lotText(where, 13, false, 0xFF4B5563));
            line.addView(left, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
            TextView q = lotText(CircaClient.qty(row.onHand) + unit, 15, true, row.onHand < 0 ? 0xFFB3261E : 0xFF1F2937);
            q.setPadding(dp(8), 0, 0, 0);
            line.addView(q, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT));
            lotBox.addView(line);
        }
        if (rows.size() > MAX_PANEL_LOTS) {
            lotBox.addView(lotText("… còn " + (rows.size() - MAX_PANEL_LOTS) + " lô, chạm để xem", 13, false, 0xFF6B7280));
        }
    }

    private TextView lotText(String text, float sp, boolean bold, int color) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics());
    }

    /** Appends "label value" (value darker, monospace for codes); a label stays with its value when wrapping. */
    private static void field(SpannableStringBuilder b, String label, String value, boolean mono) {
        if (value == null || value.isEmpty()) return;
        if (b.length() > 0) b.append("   ");
        b.append(label).append('\u00A0');
        int start = b.length();
        b.append(value);
        b.setSpan(new ForegroundColorSpan(0xFF111827), start, b.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        if (mono) b.setSpan(new TypefaceSpan("monospace"), start, b.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
    }

    private static void showLine(TextView t, CharSequence text) {
        t.setText(text);
        t.setVisibility(text.length() > 0 ? View.VISIBLE : View.GONE);
    }

    // ------------------------------------------------------------------ stock + popup

    /** Fetches stock and product details off the UI thread, then refreshes every view showing {@code r}. */
    private void loadExtra(final LookupResult r, final boolean force) {
        if (destroyed) return;
        loadNw(r, force);
        // Numbers from another store must never be shown as the current store's stock.
        dropStockOfOtherStore(r);
        r.stockLoading = true;
        r.stockError = null;
        refreshViewsFor(r);
        net.execute(new Runnable() {
            @Override public void run() {
                // Scans queue up on a slow network; skip results that are no longer on screen.
                if (!force && r != current && r != popupFor) {
                    ui.post(new Runnable() {
                        @Override public void run() { r.stockLoading = false; refreshViewsFor(r); }
                    });
                    return;
                }
                Resolver.Extra fetched;
                try {
                    fetched = app.resolver().fetchExtra(r.productId, force);
                } catch (RuntimeException e) {
                    fetched = new Resolver.Extra();
                    fetched.error = "Lỗi khi lấy tồn kho: " + e;
                }
                final Resolver.Extra x = fetched;
                ui.post(new Runnable() {
                    @Override public void run() {
                        if (destroyed) return;
                        r.stockLoading = false;
                        if (x.detail != null) r.detail = x.detail;
                        if (x.stock != null) r.stock = x.stock;
                        // A forced refresh re-read the tag configuration: it may have been edited.
                        // (applyTag leaves a KHÔNG DÁN TEM result alone: the list decides there.)
                        if (r.hasProduct() && Resolver.applyTag(r, x.tag, app.repo().get(r.productId),
                                app.settings().circaClientId())) {
                            // Warnings of resolve() about a missing configuration no longer hold.
                            if (r.warning != null && (r.warning.startsWith("Circa chưa cấu hình")
                                    || r.warning.startsWith("Product "))) r.warning = null;
                            if (r == current) showCard(r);
                        }
                        // The store may have changed while this was in flight.
                        dropStockOfOtherStore(r);
                        r.stockError = x.error;
                        refreshViewsFor(r);
                    }
                });
            }
        });
    }

    /** Counts the product's RFID tags on Nextwaves on its own executor; refreshes the views when done. */
    private void loadNw(final LookupResult r, final boolean force) {
        dropNwOfOtherWarehouse(r);
        r.nwLoading = true;
        r.nwError = null;
        nwNet.execute(new Runnable() {
            @Override public void run() {
                if (!force && r != current && r != popupFor) {
                    ui.post(new Runnable() {
                        @Override public void run() { r.nwLoading = false; refreshViewsFor(r); }
                    });
                    return;
                }
                Resolver.NwExtra fetched;
                try {
                    fetched = app.resolver().fetchNw(r.productId, force);
                } catch (RuntimeException e) {
                    fetched = new Resolver.NwExtra();
                    fetched.error = "Lỗi khi đếm thẻ Nextwaves: " + e;
                }
                final Resolver.NwExtra x = fetched;
                ui.post(new Runnable() {
                    @Override public void run() {
                        if (destroyed) return;
                        r.nwLoading = false;
                        if (x.stock != null) r.nw = x.stock;
                        if (x.setup) r.nw = null;
                        // The store (and so the NW warehouse) may have changed while this was in flight.
                        dropNwOfOtherWarehouse(r);
                        r.nwError = x.error;
                        r.nwSetup = x.setup;
                        refreshViewsFor(r);
                    }
                });
            }
        });
    }

    /**
     * Looks up the parent QR of the scanned label on Nextwaves. Nothing to do for a product-id
     * lookup (no label) or a thuocsi.vn label (its own parent).
     */
    private void loadParent(final LookupResult r, final boolean force) {
        if (destroyed || r.code == null || r.parentSelf || r.status == LookupResult.CONFIG || r.parentLoading) return;
        // A code no service resolved is most likely a misread: do not spend a call on it.
        if (r.status == LookupResult.ERROR && r.productId < 0 && !force) return;
        r.parentLoading = true;
        r.parentError = null;
        refreshViewsFor(r);
        parentNet.execute(new Runnable() {
            @Override public void run() {
                if (!force && r != current && r != popupFor) {
                    ui.post(new Runnable() {
                        @Override public void run() { r.parentLoading = false; refreshViewsFor(r); }
                    });
                    return;
                }
                Resolver.ParentExtra fetched;
                try {
                    fetched = app.resolver().fetchParent(r.code, force);
                } catch (RuntimeException e) {
                    fetched = new Resolver.ParentExtra();
                    fetched.error = "lỗi khi tra Nextwaves: " + e;
                }
                final Resolver.ParentExtra x = fetched;
                ui.post(new Runnable() {
                    @Override public void run() {
                        if (destroyed) return;
                        r.parentLoading = false;
                        if (x.run != null) {
                            r.run = x.run;
                            if (x.run.found) r.parentQr = x.run.parentQr;
                        }
                        r.parentError = x.error;
                        refreshViewsFor(r);
                    }
                });
            }
        });
    }

    private void dropNwOfOtherWarehouse(LookupResult r) {
        if (r.nw != null && !r.nw.warehouseId.equalsIgnoreCase(app.settings().nwWarehouseId())) r.nw = null;
    }

    private void dropStockOfOtherStore(LookupResult r) {
        if (r.stock != null && !r.stock.storeId.equals(app.settings().storeId())) r.stock = null;
    }

    private void refreshViewsFor(LookupResult r) {
        if (r == current) renderPanel(r);
        adapter.notifyDataSetChanged();
        if (popup != null && popup.isShowing() && popup.result() == r) popup.render();
    }

    private void openPopup(LookupResult r) {
        if (popup != null) popup.dismiss();
        popup = new ScanDetailDialog(this, r, new ScanDetailDialog.Host() {
            @Override public void loadExtra(LookupResult res, boolean force) {
                MainActivity.this.loadExtra(res, force);
                if (force) loadParent(res, true);
            }
            @Override public void openHistory(LookupResult res) { MainActivity.this.openHistory(res); }
            @Override public void editTag(LookupResult res) { openTagConfig(res.productId); }
            @Override public void popupClosed(LookupResult res) {
                if (popupFor == res) popupFor = null;
                input.requestFocus();
            }
        });
        popupFor = r;
        popup.show();
        input.requestFocus();
        // An old scan opened from the history may never have had its stock fetched (or it failed),
        // or its numbers are hours old (seen on the PDA: opened at 23:22, stock from 20:56).
        // Not forced: within Resolver.STOCK_TTL_MS the cached numbers are reused without a call.
        long now = System.currentTimeMillis();
        boolean stale = r.stock == null || now - r.stock.fetchedAt >= Resolver.STOCK_TTL_MS
                || r.nw == null || now - r.nw.fetchedAt >= Resolver.STOCK_TTL_MS;
        if (r.hasProduct() && stale && !r.stockLoading && !r.nwLoading) loadExtra(r, false);
        if (r.parentQr == null && r.run == null) loadParent(r, false);
    }

    /** 30-day stock movements of the product of {@code r}, on top of whatever is showing. */
    private void openHistory(LookupResult r) {
        if (destroyed || !r.hasProduct()) return;
        if (historyDialog != null) historyDialog.dismiss();
        historyDialog = new StockHistoryDialog(this, r, new StockHistoryDialog.Host() {
            @Override public void loadHistory(StockHistoryDialog d, boolean force) { MainActivity.this.loadHistory(d, force); }
            @Override public void historyClosed(StockHistoryDialog d) {
                if (historyDialog == d) historyDialog = null;
                input.requestFocus();
            }
        });
        historyDialog.show();
        input.requestFocus();
        loadHistory(historyDialog, false);
    }

    private void loadHistory(final StockHistoryDialog d, final boolean force) {
        if (destroyed) return;
        d.setLoading();
        final long productId = d.productId();
        histNet.execute(new Runnable() {
            @Override public void run() {
                Resolver.HistoryExtra fetched;
                try {
                    fetched = app.resolver().fetchHistory(productId, force);
                } catch (RuntimeException e) {
                    fetched = new Resolver.HistoryExtra();
                    fetched.error = "Lỗi khi lấy lịch sử tồn kho: " + e;
                }
                final Resolver.HistoryExtra x = fetched;
                ui.post(new Runnable() {
                    @Override public void run() {
                        // Closed meanwhile (button, Back or a new scan): nothing to show it on.
                        if (destroyed || !d.isShowing()) return;
                        d.setResult(x);
                    }
                });
            }
        });
    }

    @Override
    public void onBackPressed() {
        // The popups do not take key focus (so scanners keep working), so Back arrives here.
        if (historyDialog != null && historyDialog.isShowing()) {
            historyDialog.dismiss();
            return;
        }
        if (popup != null && popup.isShowing()) {
            popup.dismiss();
            return;
        }
        if (findMode) {
            setFindMode(false);
            return;
        }
        super.onBackPressed();
    }

    private void updateCounters() {
        counters.setText(countersText(cntThuong, cntGap, cntNone, cntOther));
    }

    /**
     * "Thường 3  ·  Gập 2  ·  Không dán 1  ·  Khác/lỗi 0". The spaces inside an item do not break,
     * so on a narrow PDA the line wraps between items, never inside one.
     */
    static String countersText(int thuong, int gap, int none, int other) {
        return "Thường\u00A0" + thuong + "  ·  Gập\u00A0" + gap + "  ·  Không\u00A0dán\u00A0" + none
                + "  ·  Khác/lỗi\u00A0" + other;
    }

    /** "Có bản mới 1.7.0 · bấm để cập nhật" under the store bar while a newer APK is published. */
    private void refreshUpdateBar() {
        String newer = app.updates().available();
        if (newer == null) {
            updateBar.setVisibility(View.GONE);
            return;
        }
        updateBar.setText("⬇ Có bản mới " + newer + " · bấm để cập nhật");
        updateBar.setVisibility(View.VISIBLE);
    }

    private void openUpdatePage() {
        if (!app.updates().open(this)) {
            Toast.makeText(this, "PDA này không có trình duyệt để mở trang tải.", Toast.LENGTH_LONG).show();
        }
    }
}
