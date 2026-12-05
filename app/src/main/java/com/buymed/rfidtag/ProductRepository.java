package com.buymed.rfidtag;

import android.content.Context;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Collection;
import java.util.Collections;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * Local product -> tag-type table, held in memory. Uses the file imported on the device when
 * there is one, otherwise the copy bundled in the APK (assets/products.dat).
 */
public final class ProductRepository {
    /** gzip TSV; not named .gz because the build tools would silently unpack and rename it. */
    static final String ASSET = "products.dat";
    static final String IMPORTED = "products.tsv.gz";
    /** Exists next to {@link #IMPORTED} when that file was written by the Circa sync, not a file import. */
    static final String SYNCED = "products.synced";

    private volatile Map<Long, Product> map = Collections.emptyMap();
    private volatile String sourceLabel = "";
    /** Same as {@link #sourceLabel} without "Dữ liệu", for the one-line header of the scan screen. */
    private volatile String shortSourceLabel = "";
    private volatile String loadError;
    private volatile CountDownLatch ready = new CountDownLatch(1);

    public void loadAsync(final Context ctx) {
        new Thread(new Runnable() {
            @Override public void run() { load(ctx.getApplicationContext()); }
        }, "load-products").start();
    }

    synchronized void load(Context ctx) {
        CountDownLatch latch = ready;
        try {
            File f = importedFile(ctx);
            if (f.exists()) {
                InputStream in = new FileInputStream(f);
                map = ProductStore.read(in);
                label(f.lastModified(), syncedMark(ctx).exists());
            } else {
                map = ProductStore.read(ctx.getAssets().open(ASSET));
                sourceLabel = "Dữ liệu gốc " + ctx.getString(R.string.builtin_data_date);
                shortSourceLabel = "gốc " + ctx.getString(R.string.builtin_data_date);
            }
            loadError = null;
        } catch (IOException e) {
            loadError = "Không đọc được dữ liệu: " + e.getMessage();
        } finally {
            latch.countDown();
        }
    }

    public boolean awaitReady(long ms) {
        try {
            return ready.await(ms, TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    public boolean isReady() { return ready.getCount() == 0; }
    public Product get(long id) { return map.get(id); }
    /** The table in use; never modified after it is published, so safe to read from any thread. */
    Map<Long, Product> snapshot() { return map; }
    public int size() { return map.size(); }
    public String sourceLabel() { return sourceLabel; }
    public String shortSourceLabel() { return shortSourceLabel; }
    public String loadError() { return loadError; }

    /** Saves a freshly imported table to internal storage and swaps it in. */
    public synchronized void replace(Context ctx, Map<Long, Product> products) throws IOException {
        replace(ctx, products, false);
    }

    /** Same, for a table rebuilt from Circa's global tag configuration. */
    public synchronized void replaceSynced(Context ctx, Map<Long, Product> products) throws IOException {
        replace(ctx, products, true);
    }

    private void replace(Context ctx, Map<Long, Product> products, boolean synced) throws IOException {
        File target = importedFile(ctx);
        File tmp = new File(target.getPath() + ".tmp");
        Collection<Product> values = products.values();
        FileOutputStream out = new FileOutputStream(tmp);
        ProductStore.write(values, out);
        if (!tmp.renameTo(target)) {
            tmp.delete();
            throw new IOException("Không ghi được file dữ liệu");
        }
        File mark = syncedMark(ctx);
        if (synced) {
            new FileOutputStream(mark).close();
        } else {
            mark.delete();
        }
        map = products;
        label(target.lastModified(), synced);
        loadError = null;
    }

    private void label(long when, boolean synced) {
        if (synced) {
            sourceLabel = "Đồng bộ từ Circa (Global) " + DateFmt.dateTime(when);
            // Day only: the header of the scan screen has no room for the time (Settings shows it).
            shortSourceLabel = "Circa " + DateFmt.shortDateTime(when).substring(0, 5);
        } else {
            sourceLabel = "Dữ liệu nhập " + DateFmt.dateTime(when);
            shortSourceLabel = "nhập " + DateFmt.shortDateTime(when);
        }
    }

    /** Drops the imported file and goes back to the table bundled in the APK. */
    public synchronized void resetToBuiltIn(Context ctx) {
        importedFile(ctx).delete();
        syncedMark(ctx).delete();
        ready = new CountDownLatch(1);
        load(ctx);
    }

    public boolean hasImported(Context ctx) { return importedFile(ctx).exists(); }

    private static File syncedMark(Context ctx) {
        return new File(ctx.getFilesDir(), SYNCED);
    }

    private static File importedFile(Context ctx) {
        return new File(ctx.getFilesDir(), IMPORTED);
    }
}
