package com.buymed.rfidtag;

import android.app.Activity;
import android.app.Dialog;
import android.content.DialogInterface;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.widget.BaseAdapter;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.TextView;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.Locale;

/**
 * Popup with the stock movements of one product in the selected store over the last
 * {@link #DAYS} days: opening balance, in, out, stock now, then every movement, newest first.
 */
final class StockHistoryDialog {
    static final int DAYS = 30;

    interface Host {
        /** Fetch the history and hand it to {@link #setResult}. */
        void loadHistory(StockHistoryDialog d, boolean force);

        void historyClosed(StockHistoryDialog d);
    }

    private final Activity act;
    private final LookupResult r;
    private final Host host;
    private final Dialog dialog;
    private final TextView sub, status;
    private final LinearLayout summary;
    private final ArrayList<CircaClient.Move> moves = new ArrayList<CircaClient.Move>();
    private final MoveAdapter adapter = new MoveAdapter();
    private CircaClient.History history;
    private boolean loading;

    StockHistoryDialog(Activity act, LookupResult r, Host host) {
        this.act = act;
        this.r = r;
        this.host = host;
        dialog = new Dialog(act, R.style.PopupTheme);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        dialog.setContentView(R.layout.dialog_history);
        View head = dialog.findViewById(R.id.hs_head);
        ((GradientDrawable) head.getBackground().mutate()).setColor(0xFF1F5FA8);
        ((TextView) dialog.findViewById(R.id.hs_title)).setText("Lịch sử tồn · ID " + r.productId + " · " + DAYS + " ngày");
        sub = (TextView) dialog.findViewById(R.id.hs_sub);
        TextView name = (TextView) dialog.findViewById(R.id.hs_name);
        String n = r.displayName();
        name.setText(n != null ? n : "");
        name.setVisibility(n != null ? View.VISIBLE : View.GONE);
        status = (TextView) dialog.findViewById(R.id.hs_status);
        summary = (LinearLayout) dialog.findViewById(R.id.hs_summary);
        ((ListView) dialog.findViewById(R.id.hs_list)).setAdapter(adapter);

        View.OnClickListener close = new View.OnClickListener() {
            @Override public void onClick(View v) { dialog.dismiss(); }
        };
        dialog.findViewById(R.id.hs_x).setOnClickListener(close);
        dialog.findViewById(R.id.hs_close).setOnClickListener(close);
        dialog.findViewById(R.id.hs_refresh).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                if (!loading) StockHistoryDialog.this.host.loadHistory(StockHistoryDialog.this, true);
            }
        });
        dialog.setOnDismissListener(new DialogInterface.OnDismissListener() {
            @Override public void onDismiss(DialogInterface d) { StockHistoryDialog.this.host.historyClosed(StockHistoryDialog.this); }
        });
        // Same as the scan popup: no key focus, so a wedge scanner keeps typing into the scan field
        // behind it and the new scan closes this. Back is handled by MainActivity.onBackPressed.
        Window w = dialog.getWindow();
        if (w != null) {
            w.setFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
        }
    }

    void show() {
        render(null);
        dialog.show();
        Window w = dialog.getWindow();
        if (w != null) w.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
    }

    boolean isShowing() { return dialog.isShowing(); }
    long productId() { return r.productId; }
    void dismiss() { if (dialog.isShowing()) dialog.dismiss(); }

    void setLoading() {
        loading = true;
        render(null);
    }

    /** Called on the UI thread with what {@link Resolver#fetchHistory} returned. */
    void setResult(Resolver.HistoryExtra x) {
        loading = false;
        // A failed refresh keeps the movements already on screen and says so.
        if (x.history != null) history = x.history;
        render(x.error);
    }

    // ------------------------------------------------------------------ rendering

    private void render(String error) {
        summary.removeAllViews();
        moves.clear();
        status.setTextColor(0xFF6B7280);
        if (history == null) {
            sub.setText(r.storeLabel != null ? r.storeLabel : "");
            summary.setVisibility(View.GONE);
            if (error != null) {
                status.setText(error);
                status.setTextColor(0xFFB3261E);
            } else {
                status.setText(loading ? "Đang tải lịch sử từ Circa…" : "");
            }
            adapter.notifyDataSetChanged();
            return;
        }
        CircaClient.HistoryView v = CircaClient.historyView(history, history.fetchedAt, DAYS);
        SimpleDateFormat day = new SimpleDateFormat("dd/MM/yyyy", Locale.US);
        StringBuilder s = new StringBuilder(day.format(new Date(v.from))).append(" → ").append(day.format(new Date(v.to)));
        if (history.storeName != null && !history.storeName.isEmpty()) s.append(" · ").append(history.storeName);
        sub.setText(s);

        String unit = history.baseUnit != null ? " " + history.baseUnit : "";
        summary.setVisibility(View.VISIBLE);
        sumRow("Tồn đầu kỳ (" + new SimpleDateFormat("dd/MM", Locale.US).format(new Date(v.from)) + ")",
                CircaClient.qty(v.opening) + unit, 0xFF1F2937, false);
        sumRow("Nhập", CircaClient.signedQty(v.in), 0xFF187A34, false);
        sumRow("Xuất", CircaClient.signedQty(-v.out), 0xFFB3261E, false);
        if (Math.abs(v.internalNet) > 1e-9) {
            // Moves inside the store should cancel out; show the gap rather than hide it in the totals.
            sumRow("Chuyển nội bộ chưa khớp", CircaClient.signedQty(v.internalNet), 0xFFB45309, false);
        }
        sumRow("Tồn hiện tại", CircaClient.qty(v.closing) + unit, 0xFF1F2937, true);

        moves.addAll(v.moves);
        adapter.notifyDataSetChanged();
        StringBuilder st = new StringBuilder();
        if (v.moves.isEmpty()) st.append("Không có giao dịch nào trong ").append(DAYS).append(" ngày.");
        else st.append(v.moves.size()).append(" giao dịch");
        st.append(v.moves.isEmpty() ? " Cập nhật " : " · cập nhật ").append(DateFmt.time(history.fetchedAt));
        if (loading) st.append(" · đang làm mới…");
        if (error != null) {
            st.append("\nLàm mới lỗi: ").append(error);
            status.setTextColor(0xFFB45309);
        }
        status.setText(st);
    }

    private void sumRow(String label, String value, int valueColor, boolean bold) {
        LinearLayout row = new LinearLayout(act);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setPadding(0, dp(2), 0, dp(2));
        TextView l = new TextView(act);
        l.setText(label);
        l.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f);
        l.setTextColor(0xFF4B5563);
        if (bold) l.setTypeface(Typeface.DEFAULT_BOLD);
        row.addView(l, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        TextView val = new TextView(act);
        val.setText(value);
        val.setTextSize(TypedValue.COMPLEX_UNIT_SP, bold ? 16 : 15);
        val.setTextColor(valueColor);
        val.setTypeface(Typeface.DEFAULT_BOLD);
        val.setGravity(Gravity.RIGHT);
        row.addView(val, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        summary.addView(row);
    }

    private int dp(int v) {
        return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, act.getResources().getDisplayMetrics());
    }

    private final class MoveAdapter extends BaseAdapter {
        @Override public int getCount() { return moves.size(); }
        @Override public Object getItem(int position) { return moves.get(position); }
        @Override public long getItemId(int position) { return position; }
        @Override public boolean isEnabled(int position) { return false; }

        @Override
        public View getView(int position, View convertView, ViewGroup parent) {
            View v = convertView != null ? convertView
                    : act.getLayoutInflater().inflate(R.layout.item_move, parent, false);
            CircaClient.Move m = moves.get(position);
            boolean internal = CircaClient.isInternal(m.type);
            ((TextView) v.findViewById(R.id.mv_title)).setText(DateFmt.shortDateTime(m.time) + "  "
                    + CircaClient.moveLabel(m.type) + (internal ? " · nội bộ" : ""));

            StringBuilder lot = new StringBuilder();
            if (m.lot != null) lot.append("Lô ").append(m.lot);
            if (m.expiry != null) lot.append(lot.length() > 0 ? " · " : "").append("HSD ").append(m.expiry);
            if (m.location != null) lot.append(lot.length() > 0 ? " · " : "").append(m.location);
            text(v, R.id.mv_lot, lot);

            StringBuilder doc = new StringBuilder();
            if (m.ref != null) doc.append(m.ref);
            if (m.doc != null && !m.doc.equals(m.ref)) doc.append(doc.length() > 0 ? " · " : "").append(m.doc);
            if (m.sku != null) doc.append(doc.length() > 0 ? " · " : "").append(m.sku);
            text(v, R.id.mv_doc, doc);

            TextView q = (TextView) v.findViewById(R.id.mv_qty);
            q.setText(m.sign == 0 ? CircaClient.qty(m.qty) : CircaClient.signedQty(m.signed()));
            // Internal moves do not change what the store holds: keep them visually quiet.
            q.setTextColor(internal || m.sign == 0 ? 0xFF6B7280 : m.sign > 0 ? 0xFF187A34 : 0xFFB3261E);
            return v;
        }

        private void text(View row, int id, CharSequence s) {
            TextView t = (TextView) row.findViewById(id);
            t.setText(s);
            t.setVisibility(s.length() > 0 ? View.VISIBLE : View.GONE);
        }
    }
}
