import com.android.apksig.ApkSigner;
import com.android.apksig.ApkVerifier;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.nio.file.Files;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.cert.Certificate;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.List;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipOutputStream;

/**
 * Last step of tools/build_win.sh (no Android SDK on the machine): puts classes.dex into the APK
 * that aapt2 linked, signs it v1+v2 with apksig, verifies it, checks that stored entries are
 * 4-byte aligned and prints the SHA-256 of the signing certificate.
 *
 *   java -cp apksig.jar tools/ApkSign.java in.apk classes.dex out.apk keystore password alias [cert-sha256]
 *
 * With a certificate hash given, a different signing certificate is an error (an APK signed with
 * another key cannot be installed over the one on the PDAs).
 */
public class ApkSign {
    public static void main(String[] a) throws Exception {
        if (a.length < 6) {
            System.err.println("usage: ApkSign in.apk classes.dex out.apk keystore password alias [cert-sha256]");
            System.exit(2);
        }
        File in = new File(a[0]), dex = new File(a[1]), out = new File(a[2]);
        File merged = new File(out.getPath() + ".unsigned");
        merge(in, dex, merged);

        KeyStore ks = KeyStore.getInstance("PKCS12");
        try (InputStream s = new FileInputStream(a[3])) {
            ks.load(s, a[4].toCharArray());
        }
        PrivateKey key = (PrivateKey) ks.getKey(a[5], a[4].toCharArray());
        if (key == null) throw new IllegalStateException("no key with alias " + a[5]);
        List<X509Certificate> certs = new ArrayList<X509Certificate>();
        for (Certificate c : ks.getCertificateChain(a[5])) certs.add((X509Certificate) c);
        ApkSigner.SignerConfig signer = new ApkSigner.SignerConfig.Builder("rfidtag", key, certs).build();
        new ApkSigner.Builder(Collections.singletonList(signer))
                .setInputApk(merged).setOutputApk(out).setMinSdkVersion(21)
                .setV1SigningEnabled(true).setV2SigningEnabled(true).setV3SigningEnabled(false)
                .build().sign();
        Files.delete(merged.toPath());

        ApkVerifier.Result r = new ApkVerifier.Builder(out).setMinCheckedPlatformVersion(21).build().verify();
        if (!r.isVerified() || !r.isVerifiedUsingV1Scheme() || !r.isVerifiedUsingV2Scheme()) {
            for (Object e : r.getErrors()) System.err.println("verify: " + e);
            throw new IllegalStateException("signature does not verify (v1=" + r.isVerifiedUsingV1Scheme()
                    + " v2=" + r.isVerifiedUsingV2Scheme() + ")");
        }
        String sha = hex(MessageDigest.getInstance("SHA-256").digest(r.getSignerCertificates().get(0).getEncoded()));
        System.out.println("signed v1+v2, verified; certificate SHA-256 " + sha);
        if (a.length > 6 && !a[6].isEmpty() && !a[6].equalsIgnoreCase(sha)) {
            throw new IllegalStateException("certificate is not the release one (" + a[6] + ")");
        }
        checkAlignment(out);
        System.out.println("APK SHA-256 " + hex(MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(out.toPath())))
                + "  " + out.length() + " bytes");
    }

    /** Copies every entry keeping its compression method (assets/*.dat and resources.arsc stay stored), adds the dex. */
    private static void merge(File in, File dex, File out) throws Exception {
        try (ZipFile z = new ZipFile(in); ZipOutputStream o = new ZipOutputStream(new FileOutputStream(out))) {
            for (Enumeration<? extends ZipEntry> e = z.entries(); e.hasMoreElements(); ) {
                ZipEntry src = e.nextElement();
                if (src.getName().equals("classes.dex")) continue;
                byte[] data;
                try (InputStream s = z.getInputStream(src)) {
                    data = readAll(s);
                }
                put(o, src.getName(), data, src.getMethod());
            }
            put(o, "classes.dex", Files.readAllBytes(dex.toPath()), ZipEntry.DEFLATED);
        }
    }

    private static void put(ZipOutputStream o, String name, byte[] data, int method) throws Exception {
        ZipEntry e = new ZipEntry(name);
        e.setMethod(method);
        e.setTime(315532800000L); // 1980-01-01: the same bytes in give the same APK out
        if (method == ZipEntry.STORED) {
            CRC32 crc = new CRC32();
            crc.update(data);
            e.setSize(data.length);
            e.setCompressedSize(data.length);
            e.setCrc(crc.getValue());
        }
        o.putNextEntry(e);
        o.write(data);
        o.closeEntry();
    }

    /** Android maps stored entries straight from the APK, which needs their data on a 4-byte boundary. */
    private static void checkAlignment(File apk) throws Exception {
        try (RandomAccessFile f = new RandomAccessFile(apk, "r")) {
            long len = f.length(), eocd = -1;
            for (long p = len - 22; p >= Math.max(0, len - 66000); p--) {
                f.seek(p);
                if (le(f, 4) == 0x06054b50L) { eocd = p; break; }
            }
            if (eocd < 0) throw new IllegalStateException("no zip end record");
            f.seek(eocd + 10);
            int count = (int) le(f, 2);
            f.seek(eocd + 16);
            long cd = le(f, 4);
            int stored = 0;
            for (int i = 0; i < count; i++) {
                f.seek(cd + 10);
                int method = (int) le(f, 2);
                f.seek(cd + 28);
                int nameLen = (int) le(f, 2), extraLen = (int) le(f, 2), commentLen = (int) le(f, 2);
                f.seek(cd + 42);
                long local = le(f, 4);
                byte[] name = new byte[nameLen];
                f.seek(cd + 46);
                f.readFully(name);
                cd += 46 + nameLen + extraLen + commentLen;
                if (method != 0) continue;
                f.seek(local + 26);
                long data = local + 30 + le(f, 2) + le(f, 2);
                stored++;
                if (data % 4 != 0) throw new IllegalStateException("not 4-byte aligned: " + new String(name, "UTF-8"));
            }
            System.out.println(stored + " stored entries, all 4-byte aligned");
        }
    }

    private static long le(RandomAccessFile f, int bytes) throws Exception {
        long v = 0;
        for (int i = 0; i < bytes; i++) v |= (long) f.readUnsignedByte() << (8 * i);
        return v;
    }

    private static byte[] readAll(InputStream in) throws Exception {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
        return b.toByteArray();
    }

    private static String hex(byte[] b) {
        StringBuilder s = new StringBuilder();
        for (byte x : b) s.append(String.format("%02x", x));
        return s.toString();
    }
}
