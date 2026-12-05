package com.buymed.rfidtag;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.os.Handler;
import android.os.Looper;

import java.util.ArrayList;
import java.util.List;

/**
 * Runs {@link GlobalSync} in the background: once every {@link #EVERY_MS} while the app is in
 * use (the scan screen asks every few minutes whether it is due), or at once from Settings. One
 * run at a time for the whole process; scanning goes on meanwhile and sees the new table as soon
 * as it is swapped in.
 */
final class SyncManager {
    static final long EVERY_MS = 24L * 60 * 60 * 1000;
    /** After a failed run the next automatic one waits this long, not a whole day. */
    static final long RETRY_MS = 60L * 60 * 1000;
    /** The catalogue is walked at least this often even when its size looks unchanged. */
    static final long WALK_EVERY_MS = 7 * EVERY_MS;

    private final Context ctx;
    private final ProductRepository repo;
    private final Settings settings;
    private final Handler ui = new Handler(Looper.getMainLooper());
    /** Touched on the UI thread only. */
    private final ArrayList<Runnable> listeners = new ArrayList<Runnable>();
    private volatile boolean running;
    private volatile boolean cancel;
    private volatile String progress = "";
    private volatile Thread worker;

    SyncManager(Context ctx, ProductRepository repo, Settings settings) {
        this.ctx = ctx.getApplicationContext();
        this.repo = repo;
        this.settings = settings;
    }

    boolean running() { return running; }

    /** "Đang đọc cấu hình tem Global 35%" while running, else "". */
    String progress() { return running ? progress : ""; }

    /** Called on the UI thread whenever the progress or the outcome changes. */
    void addListener(Runnable r) { if (!listeners.contains(r)) listeners.add(r); }
    void removeListener(Runnable r) { listeners.remove(r); }

    /** Why a run cannot start now, or null when it can. */
    String blocker() {
        if (running) return "Đang đồng bộ.";
        if (!settings.online()) return "Đang tắt tra cứu online.";
        if (!settings.hasCircaKey()) return "Chưa có khóa API Circa.";
        if (!repo.isReady() || repo.loadError() != null) return "Dữ liệu local chưa tải xong.";
        return null;
    }

    /** An automatic run is due: switched on, possible, a day since the last one, an hour since a failure. */
    boolean due(long now) {
        if (!settings.syncAuto() || blocker() != null) return false;
        if (now - settings.syncAt() < EVERY_MS && settings.syncAt() <= now) return false;
        if (now - settings.syncTryAt() < RETRY_MS && settings.syncTryAt() <= now) return false;
        // Without a network the attempt would only burn the hour of back-off.
        return hasNetwork();
    }

    /** Starts the automatic run when it is due. UI thread. */
    boolean startIfDue() {
        return due(System.currentTimeMillis()) && start();
    }

    /** Starts a run now, whatever the schedule says. UI thread. False when it cannot start. */
    boolean start() {
        if (blocker() != null) return false;
        running = true;
        cancel = false;
        progress = "Bắt đầu đồng bộ";
        final long startedAt = System.currentTimeMillis();
        settings.syncAttempt(startedAt);
        final CircaClient.Auth auth = CircaClient.Auth.of(settings);
        final int knownTotal = settings.syncTotal();
        final boolean forceWalk = startedAt - settings.syncWalkAt() >= WALK_EVERY_MS;
        Thread t = new Thread(new Runnable() {
            @Override public void run() {
                GlobalSync.Result res;
                String message;
                try {
                    res = GlobalSync.run(new GlobalSync.Source() {
                        @Override public CircaClient.Reply<CircaClient.ProductPage> page(String cursor, boolean withTotal) {
                            return CircaClient.productPage(auth, cursor, withTotal);
                        }
                        @Override public CircaClient.Reply<List<CircaClient.TagConfig>> tags(List<Long> ids) {
                            return CircaClient.tagConfigs(auth, ids, true);
                        }
                    }, repo.snapshot(), knownTotal, forceWalk, monitor);
                    if (res.ok) {
                        repo.replaceSynced(ctx, res.products);
                        long secs = (System.currentTimeMillis() - startedAt) / 1000;
                        message = res.summary() + " · " + res.calls + " lần gọi, " + secs + " giây";
                        settings.syncDone(System.currentTimeMillis(), res.walked ? res.remoteTotal : knownTotal,
                                res.walked, message);
                    } else {
                        message = res.error;
                        // Stopped by hand: not a failure to wait an hour for.
                        settings.syncFailed(message, res.cancelled);
                    }
                } catch (Exception e) {
                    message = "Lỗi khi đồng bộ: " + e;
                    settings.syncFailed(message, false);
                } catch (OutOfMemoryError e) {
                    message = "Máy không đủ bộ nhớ để đồng bộ.";
                    settings.syncFailed(message, false);
                }
                running = false;
                worker = null;
                notifyListeners();
            }
        }, "global-sync");
        t.setPriority(Thread.MIN_PRIORITY);
        worker = t;
        t.start();
        notifyListeners();
        return true;
    }

    /** Asks the running sync to stop; the table stays as it was. */
    void cancel() {
        cancel = true;
        Thread t = worker;
        if (t != null) t.interrupt();
    }

    private final GlobalSync.Monitor monitor = new GlobalSync.Monitor() {
        private int lastPercent = -2;

        @Override public void progress(String phase, int done, int total) {
            int percent = total > 0 ? (int) (100L * done / total) : -1;
            String text = percent >= 0 ? phase + " " + Math.min(100, percent) + "%" : phase;
            progress = text;
            // ~900 calls a run: only tell the screen when the figure moves.
            if (percent != lastPercent) {
                lastPercent = percent;
                notifyListeners();
            }
        }

        @Override public boolean cancelled() { return cancel; }

        @Override public boolean pause(long ms) {
            try {
                Thread.sleep(ms);
                return true;
            } catch (InterruptedException e) {
                return false;
            }
        }
    };

    private void notifyListeners() {
        ui.post(new Runnable() {
            @Override public void run() {
                // Copy: a listener may remove itself.
                ArrayList<Runnable> copy = new ArrayList<Runnable>(listeners);
                for (Runnable r : copy) r.run();
            }
        });
    }

    private boolean hasNetwork() {
        try {
            ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
            NetworkInfo ni = cm == null ? null : cm.getActiveNetworkInfo();
            return ni != null && ni.isConnected();
        } catch (SecurityException e) {
            return true;
        }
    }

    /** Two or three lines for the Settings screen: what happened last and what comes next. */
    String statusText() {
        StringBuilder b = new StringBuilder();
        long at = settings.syncAt();
        String msg = settings.syncMessage();
        if (running) {
            b.append("Đang đồng bộ: ").append(progress);
        } else if (settings.syncFailedLast()) {
            b.append("Lần gần nhất (").append(DateFmt.shortDateTime(settings.syncTryAt())).append(") chưa xong: ").append(msg);
        } else if (at > 0) {
            b.append("Lần gần nhất: ").append(DateFmt.dateTime(at));
            if (!msg.isEmpty()) b.append("\n").append(msg);
        } else {
            b.append("Chưa đồng bộ lần nào.");
        }
        if (!running) {
            if (at > 0 && settings.syncFailedLast()) b.append("\nLần thành công gần nhất: ").append(DateFmt.dateTime(at));
            String why = blocker();
            if (!settings.syncAuto()) b.append("\nTự đồng bộ đang tắt.");
            else if (why != null) b.append("\nChưa tự đồng bộ được: ").append(why);
            else if (at > 0 && !settings.syncFailedLast()) b.append("\nLần tới: sau ").append(DateFmt.dateTime(at + EVERY_MS));
            else b.append("\nSẽ tự đồng bộ khi có mạng.");
        }
        return b.toString();
    }
}
