package com.buymed.rfidtag;

import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;

import java.io.IOException;
import java.util.ArrayList;

/**
 * Tells the operator when a newer APK has been published. Once a day (the scan screen asks every
 * few minutes whether it is due) it reads the version file next to the published APK and
 * remembers the newest version; the scan screen then shows "Có bản mới", and a tap opens the
 * download page in the PDA's browser. The app never downloads or installs anything itself, so it
 * needs no extra permission.
 *
 * <p>The address comes from the local-only BuiltinKeys ({@link Settings#BUILTIN_UPDATE_URL}): a
 * build without it (CI, a fresh clone) simply never checks.
 */
final class UpdateChecker {
    private final Context ctx;
    private final Settings settings;
    private final String versionUrl;
    private final Handler ui = new Handler(Looper.getMainLooper());
    /** Touched on the UI thread only. */
    private final ArrayList<Runnable> listeners = new ArrayList<Runnable>();
    private volatile boolean running;
    private volatile String lastError;
    private int installedCode = -1;

    UpdateChecker(Context ctx, Settings settings) {
        this(ctx, settings, Settings.BUILTIN_UPDATE_URL);
    }

    UpdateChecker(Context ctx, Settings settings, String versionUrl) {
        this.ctx = ctx.getApplicationContext();
        this.settings = settings;
        this.versionUrl = versionUrl == null ? "" : versionUrl;
    }

    /** This build knows where the published APK is. */
    boolean enabled() { return !pageUrl().isEmpty(); }

    String pageUrl() { return UpdateInfo.pageUrl(versionUrl); }

    boolean isUpdateLink(String text) { return UpdateInfo.isUpdateLink(text, versionUrl); }

    boolean running() { return running; }

    @SuppressWarnings("deprecation")
    int installedCode() {
        if (installedCode < 0) {
            try {
                PackageInfo p = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
                installedCode = p.versionCode;
            } catch (Exception e) {
                installedCode = 0;
            }
        }
        return installedCode;
    }

    /** Version name of a published APK newer than the installed one, or null. */
    String available() {
        if (!enabled()) return null;
        if (!UpdateInfo.isNewer(settings.updateCode(), installedCode())) return null;
        String name = settings.updateName();
        return name.isEmpty() ? "mới" : name;
    }

    /** Called on the UI thread when a check ends. */
    void addListener(Runnable r) { if (!listeners.contains(r)) listeners.add(r); }
    void removeListener(Runnable r) { listeners.remove(r); }

    /** Starts the daily check when it is due. UI thread. */
    boolean checkIfDue() {
        if (!PublicFile.due(System.currentTimeMillis(), settings.updateAt(), settings.updateTryAt())) return false;
        return check();
    }

    /** Checks now, whatever the schedule says. UI thread. False when it cannot start. */
    boolean check() {
        if (running || !enabled() || !settings.online()) return false;
        running = true;
        settings.updateAttempt(System.currentTimeMillis());
        Thread t = new Thread(new Runnable() {
            @Override public void run() {
                String error = null;
                try {
                    UpdateInfo info = UpdateInfo.parse(PublicFile.get(versionUrl, UpdateInfo.MAX_CHARS));
                    if (info == null) error = "File phiên bản tải về không đúng định dạng.";
                    else settings.updateDone(System.currentTimeMillis(), info.versionCode, info.versionName);
                } catch (IOException e) {
                    error = "Không kiểm tra được: " + e.getMessage();
                } catch (RuntimeException e) {
                    error = "Lỗi khi kiểm tra: " + e;
                } finally {
                    // In a finally, so an Error in the worker cannot leave "running" stuck.
                    lastError = error;
                    running = false;
                    notifyListeners();
                }
            }
        }, "update-check");
        t.setPriority(Thread.MIN_PRIORITY);
        t.start();
        return true;
    }

    /** Opens the download page in the browser. False when the PDA has nothing to open it with. */
    boolean open(Context from) {
        String page = pageUrl();
        if (page.isEmpty()) return false;
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(page));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            from.startActivity(i);
            return true;
        } catch (ActivityNotFoundException e) {
            return false;
        } catch (RuntimeException e) {
            return false;
        }
    }

    private void notifyListeners() {
        ui.post(new Runnable() {
            @Override public void run() {
                // Copy: a listener may remove itself.
                ArrayList<Runnable> copy = new ArrayList<Runnable>(listeners);
                for (Runnable r : copy) r.run();
            }
        });
    }

    /** Two or three lines for the Settings screen. */
    String statusText(String installedName) {
        StringBuilder b = new StringBuilder();
        b.append("Đang cài: ").append(installedName);
        if (!enabled()) {
            b.append("\nBản này không có địa chỉ cập nhật: cài bản mới bằng file APK.");
            return b.toString();
        }
        String newer = available();
        if (running) {
            b.append("\nĐang kiểm tra bản mới…");
        } else if (newer != null) {
            b.append("\nCó bản mới ").append(newer).append(". Bấm nút dưới để mở trang tải.");
        } else if (settings.updateAt() > 0) {
            b.append("\nĐang dùng bản mới nhất (kiểm tra lúc ").append(DateFmt.dateTime(settings.updateAt())).append(").");
        } else {
            b.append("\nChưa kiểm tra bản mới lần nào.");
        }
        if (!running && lastError != null) b.append("\nLần kiểm tra gần nhất lỗi: ").append(lastError);
        return b.toString();
    }
}
