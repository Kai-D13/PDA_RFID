import com.google.zxing.BarcodeFormat;
import com.google.zxing.EncodeHintType;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel;

import java.awt.image.BufferedImage;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.EnumMap;
import java.util.Map;

import javax.imageio.ImageIO;

/**
 * Writes the text of a file as a QR code picture, for tools/publish_apk.mjs (the QR of the
 * download page that PDAs scan). The text is read from a file so a link never sits on a command
 * line or in a log.
 *
 *   java -cp zxing-core.jar tools/QrPng.java link.txt qr.png [pixels-per-module]
 */
public class QrPng {
    public static void main(String[] a) throws Exception {
        if (a.length < 2) {
            System.err.println("usage: QrPng text-file out.png [pixels-per-module]");
            System.exit(2);
        }
        String text = new String(Files.readAllBytes(Paths.get(a[0])), StandardCharsets.UTF_8).trim();
        int scale = a.length > 2 ? Integer.parseInt(a[2]) : 10;
        Map<EncodeHintType, Object> hints = new EnumMap<EncodeHintType, Object>(EncodeHintType.class);
        // M: a printed sheet in a warehouse gets scuffed; 4 modules of quiet zone as the standard asks.
        hints.put(EncodeHintType.ERROR_CORRECTION, ErrorCorrectionLevel.M);
        hints.put(EncodeHintType.MARGIN, 4);
        BitMatrix m = new QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0, hints);
        int w = m.getWidth(), h = m.getHeight();
        BufferedImage img = new BufferedImage(w * scale, h * scale, BufferedImage.TYPE_BYTE_BINARY);
        for (int y = 0; y < h * scale; y++) {
            for (int x = 0; x < w * scale; x++) {
                img.setRGB(x, y, m.get(x / scale, y / scale) ? 0xFF000000 : 0xFFFFFFFF);
            }
        }
        if (!ImageIO.write(img, "png", new File(a[1]))) throw new IllegalStateException("no PNG writer");
        System.out.println("qr: " + w + "x" + h + " modules, " + (w * scale) + " px");
    }
}
