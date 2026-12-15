package com.buymed.rfidtag;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.ArrayList;

/**
 * Holds the list of products that get no RFID label ({@link NoTagList}): the copy packed in the
 * APK (asset {@link #ASSET}, taken from web/data at build time) or the one downloaded from the
 * published web app, whichever has the higher revision. Downloaded again once a day while the
 * app is in use (the scan screen asks every few minutes whether it is due), or at once from
 * Settings. Needs no key; only the "tra cứu online" switch and a network.
 */
final class NoTagStore {
    static final String ASSET = "no-rfid.json";
    static final String FILE = "no-rfid.json";
    /** The list as GitHub Pages serves it with the web app (.github/workflows/pages.yml). */
    static final String URL = "https://kai-d13.github.io/PDA_RFID/data/no-rfid.json";

    private final Context ctx;
    private final Settings settings;
    private final Handler ui = new Handler(Looper.getMainLooper());
    /** Touched on the UI thread only. */
    private final ArrayList<Runnable> listeners = new ArrayList<Runnable>();
    private volatile NoTagList packed;
    private volatile NoTagList list;
    private volatile boolean running;
    private volatile String lastError;

    NoTagStore(Context ctx, Settings settings) {
        this.ctx = ctx.getApplicationContext();
        this.settings = settings;
        // A few kilobytes: read at once, so the first scan already knows the list.
        packed = readPacked();
        list = NoTagList.pick(packed, readDownloaded());
    }

    private NoTagList readPacked() {
        try {
            return NoTagList.parse(ApiClient.readAll(ctx.getAssets().open(ASSET)));
        } catch (IOException e) {
            return null;
        }
    }

    private NoTagList readDownloaded() {
        File f = file();
        if (!f.exists()) return null;
        try {
            return NoTagList.parse(ApiClient.readAll(new FileInputStream(f)));
        } catch (IOException e) {
            return null;
        }
    }

    private File file() {
        return new File(ctx.getFilesDir(), FILE);
    }

    /** The list in use; null only when neither the asset nor a download could be read. */
    NoTagList list() { return list; }

    boolean contains(long productId) {
        NoTagList l = list;
        return l != null && l.contains(productId);
    }

    boolean running() { return running; }

    /** Called on the UI thread when a download ends. */
    void addListener(Runnable r) { if (!listeners.contains(r)) listeners.add(r); }
    void removeListener(Runnable r) { listeners.remove(r); }

    /** Starts the daily download when it is due. UI thread. */
    boolean refreshIfDue() {
        if (!PublicFile.due(System.currentTimeMillis(), settings.noTagAt(), settings.noTagTryAt())) return false;
        return refresh();
    }

    /** Downloads the list now, whatever the schedule says. UI thread. False when it cannot start. */
    boolean refresh() {
        if (running || !settings.online()) return false;
        running = true;
        settings.noTagAttempt(System.currentTimeMillis());
        Thread t = new Thread(new Runnable() {
            @Override public void run() {
                String error = null;
                try {
                    String text = PublicFile.get(URL, NoTagList.MAX_CHARS);
                    NoTagList fresh = NoTagList.parse(text);
                    if (fresh == null) {
                        error = "File danh sách tải về không đúng định dạng.";
                    } else {
                        save(text);
                        list = NoTagList.pick(packed, fresh);
                        settings.noTagDone(System.currentTimeMillis());
                    }
                } catch (IOException e) {
                    error = "Không tải được danh sách: " + e.getMessage();
                } catch (RuntimeException e) {
                    error = "Lỗi khi tải danh sách: " + e;
                } finally {
                    // In a finally, so an Error in the worker cannot leave "running" stuck.
                    lastError = error;
                    running = false;
                    notifyListeners();
                }
            }
        }, "no-tag-list");
        t.setPriority(Thread.MIN_PRIORITY);
        t.start();
        return true;
    }

    /** Temp file then rename, so a download cut short never replaces a good file. */
    private void save(String text) throws IOException {
        File target = file();
        File tmp = new File(target.getPath() + ".tmp");
        FileOutputStream out = new FileOutputStream(tmp);
        try {
            out.write(text.getBytes(ProductStore.UTF8));
        } finally {
            out.close();
        }
        if (!tmp.renameTo(target)) {
            tmp.delete();
            throw new IOException("không ghi được file");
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
    String statusText() {
        StringBuilder b = new StringBuilder();
        NoTagList l = list;
        b.append(l == null ? "Chưa có danh sách." : l.infoLabel());
        if (running) {
            b.append("\nĐang tải danh sách…");
            return b.toString();
        }
        long at = settings.noTagAt();
        b.append(at > 0 ? "\nTải lần cuối: " + DateFmt.dateTime(at) : "\nChưa tải lần nào, đang dùng bản có sẵn trong app.");
        if (lastError != null) b.append("\nLần tải gần nhất lỗi: ").append(lastError);
        return b.toString();
    }
}
