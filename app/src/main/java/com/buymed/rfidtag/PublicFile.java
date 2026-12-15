package com.buymed.rfidtag;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * The small public files the app reads again once a day: the list of products without a label
 * ({@link NoTagStore}) and the version file of the published APK ({@link UpdateChecker}). Plain
 * GET over https; no key is ever sent here, these addresses are not Circa or Nextwaves.
 */
final class PublicFile {
    /** A file that was read is read again after this long. */
    static final long EVERY_MS = 24L * 60 * 60 * 1000;
    /** After a failed read the next automatic one waits this long, not a whole day. */
    static final long RETRY_MS = 60L * 60 * 1000;

    private PublicFile() {}

    /**
     * An automatic read is due: a day since the last good one and an hour since the last attempt.
     * A time in the future (the PDA's clock was set back) never blocks a read.
     */
    static boolean due(long now, long okAt, long tryAt) {
        if (now - okAt < EVERY_MS && okAt <= now) return false;
        if (now - tryAt < RETRY_MS && tryAt <= now) return false;
        return true;
    }

    /**
     * The body as UTF-8 text. Throws IOException for anything but HTTP 200, a body longer than
     * {@code maxBytes}, or an address that is not https. Blocking; call off the UI thread.
     */
    static String get(String url, int maxBytes) throws IOException {
        if (url == null || !url.startsWith("https://")) throw new IOException("Địa chỉ phải là https");
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(6000);
            c.setReadTimeout(12000);
            c.setUseCaches(false);
            c.setRequestProperty("Accept", "application/json, text/plain, */*");
            c.setRequestProperty("Cache-Control", "no-cache");
            int http = c.getResponseCode();
            if (http != 200) throw new IOException("HTTP " + http);
            InputStream in = c.getInputStream();
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            try {
                while ((n = in.read(buf)) > 0) {
                    if (b.size() + n > maxBytes) throw new IOException("Phản hồi quá lớn");
                    b.write(buf, 0, n);
                }
            } finally {
                in.close();
            }
            return new String(b.toByteArray(), ProductStore.UTF8);
        } catch (RuntimeException e) {
            // A malformed address or a broken platform HTTP stack: the same outcome as no answer.
            throw new IOException(String.valueOf(e));
        } finally {
            if (c != null) c.disconnect();
        }
    }
}
