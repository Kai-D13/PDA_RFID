import com.android.apksig.ApkVerifier;

import java.io.File;
import java.security.MessageDigest;
import java.security.cert.X509Certificate;
import java.util.List;

/**
 * Verifies the signature of an APK and prints the SHA-256 of its signing certificate, for
 * tools/publish_apk.mjs (an APK signed with another key cannot be installed over the app on the
 * PDAs, so it must never reach the download page).
 *
 *   java -cp apksig.jar tools/ApkCert.java app.apk      ->  cert-sha256=2441b3...
 */
public class ApkCert {
    public static void main(String[] a) throws Exception {
        if (a.length != 1) {
            System.err.println("usage: ApkCert app.apk");
            System.exit(2);
        }
        ApkVerifier.Result r = new ApkVerifier.Builder(new File(a[0])).setMinCheckedPlatformVersion(21).build().verify();
        if (!r.isVerified()) {
            System.err.println("signature does not verify: " + r.getErrors());
            System.exit(1);
        }
        List<X509Certificate> certs = r.getSignerCertificates();
        if (certs.size() != 1) {
            System.err.println("expected one signer, found " + certs.size());
            System.exit(1);
        }
        byte[] d = MessageDigest.getInstance("SHA-256").digest(certs.get(0).getEncoded());
        StringBuilder hex = new StringBuilder();
        for (byte b : d) hex.append(String.format("%02x", b));
        System.out.println("cert-sha256=" + hex);
    }
}
