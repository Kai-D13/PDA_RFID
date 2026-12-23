# HANDOFF — RFID Tem Check (PDA_RFID)

Tài liệu bàn giao cho agent/dev tiếp nhận. Viết ngày 08/11/2026, ở commit đầu tiên của repo
(`39ee828`, v1.0.0) cộng các file tài liệu này. Đọc hết trước khi sửa code.

---

## 0. TL;DR

- **v1.6.1 + web 0.2.2 (23/12/2026; APK đã đăng lên trang tải và web đưa lên GitHub Pages cùng ngày; chưa
  thử trên máy):** **Tồn POS
  không tính hàng thất lạc.** Circa giữ hàng ở vị trí `WH-MISSING` ("Kho thất lạc") trong `on_hand_qty`;
  app trừ ra, ghi riêng "thất lạc N", bỏ lô thất lạc khỏi "Theo lô" và bỏ các dòng ở kho thất lạc khỏi
  lịch sử tồn kho. Chi tiết mục 2j, số liệu API ở `docs/API.md`.
- **web 0.2.1 (16/12/2026, lên GitHub Pages 23/12/2026 cùng web 0.2.2, chưa thử trên iPhone):** sửa lỗi iPhone không quét
  được (hình camera thành dải dọc hẹp, khung ngắm rộng hơn vùng đọc thật): thẻ `<video>` nhận đúng tỉ lệ
  khung hình camera, mặc định quét 1x thay cho 2x. Chưa rõ nguyên nhân gốc bên Safari, nên phải thử lại
  trên chính máy đó sau khi đưa lên (backlog A0i). Chi tiết ở `docs/WEB.md`, mục "web 0.2.1".
- **v1.6.0 + web 0.2.0 (15/12/2026, chưa thử trên PDA / điện thoại):** (1) **Danh sách sản phẩm không dán
  tem RFID** (`web/data/no-rfid.json`, một file cho cả hai app, 55 SP): quét ra **KHÔNG DÁN TEM** dù Circa
  cấu hình tem gì; PDA tự tải lại mỗi 24 giờ từ GitHub Pages, bản web đọc khi mở trang. (2) **Cập nhật app
  PDA bằng link / mã QR**: trang tải + `version.json` trên Cloud Storage (`tools/publish_apk.mjs`), app tự
  báo "Có bản mới". **Bản 1.6.0 đã đăng 15/12/2026** (APK có khóa Nextwaves, người dùng đồng ý sau khi
  biết bucket liệt kê công khai được). Link và ảnh QR chỉ có trên máy build. (3) **Danh sách tự đồng bộ
  mỗi giờ từ Google Sheet** (workflow `no-rfid-sync.yml`, bot tự commit file danh sách lên `main`: nhớ
  `git pull`; link sheet là secret `NO_RFID_SHEET_URL`). Chi tiết mục 2i.
- **Bản web cho điện thoại (05/12/2026, thư mục `web/`):** cùng chức năng tra cứu với app PDA, quét bằng
  camera, đặt trên GitHub Pages. Tài liệu riêng ở **`docs/WEB.md`** (kiến trúc, link cài đặt, đã kiểm / chưa
  kiểm), thay đổi ghi `web/CHANGELOG.md`. Logic `web/js` viết lại từ `QrParser`, `CircaClient`,
  `NextwavesClient`, `Resolver`, `Settings`: sửa hành vi bên Java thì xem bên web có cần sửa theo không.
- **v1.5.0 (01/12/2026; người dùng thử trên PDA 02/12/2026 và báo "đạt"):** (1) **Tự đồng bộ dữ liệu local từ cấu hình tem Global
  của Circa mỗi 24 giờ** (chạy nền, có nút "Đồng bộ từ Circa ngay" trong Cài đặt) — không còn phải
  nhập file; lần chạy thật đầu tiên cho thấy bảng đóng gói 15/11 đã lệch **8.402 SP** (8.252 SP từ tem
  thường → tem gập). (2) Quét QR hiện thêm dòng **Parent QR** (mã gốc dùng để map UID ↔ EPC), lấy từ
  Nextwaves; mã `thuocsi.vn/qr/…` tự là Parent QR, không gọi API. Chi tiết mục 2h.
- **v1.4.0 (24/11/2026, chưa thử trên PDA):** v1.3.0 người dùng xác nhận đã ổn trên PDA. (1) Kho
  Nextwaves **tự nối theo mã POS** của kho Circa đang chọn (bảng 25 kho có sẵn), kho ngoài bảng tự tìm
  theo tên qua `GET /warehouses`; UUID nhập tay chỉ còn là phương án cuối. (2) Popup: nút **DS THẺ**
  cạnh "Tồn NW" thả xuống danh sách EPC đang tồn kèm số lượng trên từng thẻ. Chi tiết mục 2f.
  Bổ sung cùng bản (cùng ngày, mục 2g): (3) **Loại tem + đơn vị dán tem lấy trực tiếp từ Circa** khi
  quét (local chỉ còn là dự phòng); (4) màn **Quản lý tem RFID** (nút TEM): tìm SP → chọn loại tem +
  đơn vị RFID → Lưu lên Circa theo Client hoặc Global. **Chưa có lần gọi thật nào tới các API cấu
  hình tem bằng khóa `ck_u_`** lúc viết; sau đó người dùng đưa khóa có quyền ghi và **đã gọi thật
  được cả đọc lẫn lưu** từ code của app trên JVM (cuối mục 2g). Giao diện màn TEM chưa kiểm lại trên PDA.
- **v1.3.0 (22/11/2026, chưa thử trên PDA):** v1.2.1 người dùng xác nhận đã ổn trên PDA. Thêm
  (1) nút **TÌM ID** (bàn phím số) tra theo product ID, kết quả như khi quét QR kèm danh sách **"Theo
  lô"** (lô · HSD · SKU · vị trí · số lượng); (2) **lịch sử tồn kho 30 ngày** của sản phẩm (popup: tồn
  đầu kỳ, nhập, xuất, tồn hiện tại + từng giao dịch) từ `POST /v1/inventory/history` của Circa.
  **Chưa biết khóa `ck_u_` có được gọi endpoint lịch sử không** — phải thử trên PDA. Chi tiết mục 2e.
- **v1.2.0 (17/11/2026, chưa thử trên PDA):** theo yêu cầu UI của người dùng: hàng quét chỉ còn ô
  nhập + ABC (bỏ TRA, CAM), thẻ loại tem nhỏ lại, khung sản phẩm xếp *ID·QR → Lô·HSD → SKU → Tồn POS
  → Tồn NW*, bỏ dòng "Nguồn" ở màn chính và popup. Thêm **"Tồn NW"** = số thẻ EPC còn tồn trên
  **Nextwaves** (gọi thẳng từ PDA; khóa `nwc_pk_…:nwc_sk_…` **nhúng lúc build** từ file gitignored
  `BuiltinKeys.java`, nên **APK từ 1.2.0 không đưa lên GitHub**). Đã đối chiếu NW thật: 8/8 SP trong
  bảng test của brief khớp. Chi tiết mục 2c, API ở `docs/API.md` mục C.
- **v1.1.1 (16/11/2026):** v1.1.0 **đã chạy trên PDA thật** (Urovo CT48, màn 480×800): chọn kho, tra
  QR qua Circa, tồn kho, popup + ảnh đều chạy. Sửa lỗi giao diện thấy trên máy: **lịch sử không hiện**
  (không còn chỗ trên màn nhỏ) → cả vùng dưới ô quét giờ cuộn được; popup tự làm mới tồn kho đã cũ.
  Bản 1.1.1 **chưa thử trên PDA**. Chi tiết mục 2b.
- **v1.1.0 (15/11/2026):** luồng mới *mở app → chọn kho Circa → quét*. Tra mã QR
  mới qua **Circa POS API** (`api.v2.circa.vn`, khóa `ck_u_…`), Buymed thành dự phòng; hiện **tồn
  kho** của kho đang chọn; chạm kết quả / dòng lịch sử → popup có **ảnh sản phẩm**, tồn theo vị trí
  và lô; chữ loại tem nhỏ lại (30sp), lịch sử chữ to hơn; dữ liệu mới 72.394 SP. Chi tiết mục 2a, API
  ở `docs/API.md` mục A.
- **Mục tiêu:** trên PDA kho, quét QR Buymed trên thùng/hộp → biết ngay dán **tem thường** hay
  **tem gập**, không phải chờ API chậm.
- **Trạng thái:** v1.0.0 đã build thành APK đã ký (`dist/rfid-tem-check-1.0.0.apk`), 11 test logic
  đều đạt. Từ 08/11/2026 có **GitHub Actions** chạy `./gradlew test assembleRelease` mỗi lần push
  (mục 7d). **Chưa chạy trên thiết bị thật hay emulator nào**, **chưa gọi API thật** (máy build cũ
  không ra được mạng tới host API).
- **Ràng buộc lớn nhất:** mã QR hiện tại **không chứa product_id**, nên lần đầu gặp một mã vẫn phải
  hỏi API một lần (xem mục 3). Cách triệt để cần backend in `?p=<productId>` vào QR.
- **Việc tiếp theo ưu tiên:** người dùng cài APK và thử trên PDA thật → sửa lỗi phát sinh; chốt với
  đội QR về `?p=` và giả định "lô in". CI đã ký bằng khóa release (mục 7d).

---

## 1. Bối cảnh nghiệp vụ

- Buymed (thuocsi.vn) dán tem RFID cho sản phẩm theo cấu hình của **Circa** (đối tác RFID). Mỗi sản
  phẩm có loại tem `temthuong` (Tem thường) hoặc `temgap` (Tem gập), và đơn vị được dán tem
  (`rfid_unit_name`, ví dụ `hộp`, `chai`).
- Mã QR trên thùng/hộp là mã QR Buymed, ví dụ `thuocsi.vn/qr/1787548411337B731` hoặc
  `https://qr.v2.circa.vn/item/1757390400000MC011`.
- Hiện có API `POST /api/v1/circa/rfid-qr/check` trả đủ thông tin (gồm `rfidTagType`), nhưng người
  dùng thấy **chậm và ảnh hưởng tiến độ + hạ tầng** → muốn tra **local**. Chi tiết API: `docs/API.md`.
- Người dùng nhận một file Excel cấu hình tem (`rfid_client_san_pham_1.xlsx`, sheet
  `client_rfid_unit`) làm "database local".
- Thiết bị: **PDA Urovo CT48** (Windows nhận tên `CT48` qua USB/MTP; màn 480×800 px, ~320×533 dp;
  phiên bản Android chưa ghi lại), cài bằng file APK, không qua Google Play. Máy không có `adb` trên
  laptop; cài bằng cách chép APK vào thư mục `Download` của PDA rồi mở bằng ứng dụng Tệp.
- Người dùng: Windows, VS Code, repo clone ở `C:\tags_RFID`, giao tiếp tiếng Việt.

## 2. Hiện trạng (v1.0.0)

| Hạng mục | Trạng thái |
|---|---|
| APK đã ký, `dist/rfid-tem-check-1.0.0.apk` (1,9 MB, SHA-256 `5e9b474b…a5e4`) | ✅ build bằng `build_apk.sh` |
| `aapt dump badging`: package `com.buymed.rfidtag`, minSdk 21, targetSdk 34, quyền INTERNET/CAMERA/VIBRATE | ✅ |
| Test JUnit (11 test), gồm đọc file Excel thật 72.225 dòng | ✅ chạy tay bằng `javac`/JUnitCore |
| Chạy app trên PDA thật (08/11/2026, v1.0.0, model chưa rõ) | ⚠️ cài được, mở được, nạp 72.225 SP, nhận được mã QR thật `1792815001086C1`. Gọi API lỗi `Unable to resolve host "open-apis.buymed.com"` vì **PDA không có mạng** (từ PC host vẫn phân giải bình thường, API trả 401 khi không có token). Phát hiện: nhãn ONLINE chỉ phản ánh cài đặt; dòng "Nguồn" ghi sai bước local khi API lỗi; máy đang bật "Suy ra theo lô in" → sửa ở v1.0.1 |
| `./gradlew test assembleRelease` | ✅ trên GitHub Actions (run `42494930921`, commit `61a8594`: Gradle 8.14.3, JDK 17, ubuntu-26.04, 55 s). Chưa thử trên Windows / Android Studio |
| APK từ CI ký khóa release | ✅ run `42498277883`, artifact `rfid-tem-check-1.0.0-26e825f-release` (APK SHA-256 `1f935943…6312`): apksigner v1+v2 đạt, chứng chỉ `2441b374…5fad3` trùng `dist/rfid-tem-check-1.0.0.apk` (đối chiếu cả trên CI lẫn trên máy). `assets/products.dat` giống bản 1.0.0, lưu không nén. Vẫn là versionCode 1 — chưa phát hành |
| Artifact CI `61a8594-debug`, `99f2ed3-debug` | ⚠️ ký khóa debug (trước khi có secret), **không cài lên PDA** đang chạy 1.0.0 |
| Gọi API thật từ app | ❌ chưa (PDA chưa có mạng ở lần thử đầu) |
| Broadcast của từng hãng PDA | ❌ chưa thử; vài action là phỏng đoán (mục 6) |
| Camera scan | ❌ chưa thử trên phần cứng |
| Nhập `.xlsx` 19 MB trên PDA (tốc độ, RAM) | ❌ chưa đo |

**v1.0.1** (versionCode 2, 08/11/2026; chỉ chạy test trên CI, chưa thử trên PDA): `ApiClient.describeFailure`
đổi lỗi mạng thành câu dễ hiểu (`NO_NETWORK` khi DNS lỗi, `TIMEOUT`, `CONNECT`, `SSL` → nhắc kiểm tra ngày
giờ hoặc Wi-Fi đòi đăng nhập), kèm gợi ý nhập product ID; dòng "Nguồn" ghi "API Buymed" khi lỗi ở bước
API; nhãn đầu màn hình hiện **MẤT MẠNG** (đỏ) khi bật online mà máy không có mạng, cập nhật theo
`CONNECTIVITY_ACTION`; thêm quyền `ACCESS_NETWORK_STATE`.

### 2a. v1.1.0 (versionCode 3, 15/11/2026)

Yêu cầu người dùng: (1) cập nhật master data, (2) lịch sử dễ đọc hơn, chạm vào một lần quét cũ để
xem lại thông tin + ảnh sản phẩm, (3) kiểm tra tồn kho khi quét; luồng *vào app → chọn kho (kho trên
Circa POS) → quét → loại tem, tên, id, mã QR; chạm → ảnh, tồn kho*; chữ "Tem thường/Tem gập" nhỏ lại.
Người dùng chọn: Buymed giữ làm dự phòng; màn hình chọn kho hiện tất cả kho, có ô tìm.

| Hạng mục | Trạng thái |
|---|---|
| Dữ liệu `loai_tem_rfid_global_san_pham.xlsx` → `assets/products.dat` | ✅ 72.394 SP; so với file 05/11: +169 SP, 2.364 SP đổi loại tem (2.263 từ chưa cấu hình → tem gập, phần lớn tên "[Trùng mã]"), SP 1467 temgap/túi → temthuong/hộp |
| Test JUnit (21), gồm đọc file Excel thật bằng `TableImporter` và so **từng SP** với `products.dat` | ✅ chạy trên Windows bằng JDK 17 portable (mục 7e), sau đợt review |
| `CircaClient` gọi API thật (kho, QR, tồn kho, chi tiết, khóa sai, khóa có ký tự xuống dòng, mã không tồn tại) | ✅ chạy trên JVM bằng khóa của người dùng, 15/11/2026, sau đợt review |
| Resource XML (aapt2 compile/link), dex (d8), APK ký v1+v2 bằng khóa release, căn lề 4 byte | ✅ `dist/rfid-tem-check-1.1.0.apk` (SHA-256 `d8c9d69c…57ac1`), build trên Windows (mục 7e) sau đợt review |
| Chạy trên PDA (giao diện mới, popup, ảnh, chọn kho) | ✅ 16/11/2026 trên CT48, xem mục 2b. Chưa thử: quét khi popup đang mở, đổi kho khi đang tải tồn |
| CI (`./gradlew test assembleRelease`) cho v1.1.0 | ✅ run `43734791530` (commit `091c0fa`), bản `-release`, chứng chỉ khớp |

Ghi chú chuyển dữ liệu: `products.dat` tạo bằng chính `tools/xlsx_to_tsv.py` (Python 3.12 embeddable +
openpyxl 3.1.5 trong `.build-cache/py`, chạy `python -I`). Script được sửa để chạy đúng trên Windows:
in UTF-8 ra console (trước đó lỗi cp1252) và ghi file nén với `newline="\n"` (trước đó gzip ở chế độ
text ghi CRLF). Kết quả giải nén giống từng byte bản tạo bằng port Node dùng trước đó. SHA-256 file
`b815ff20…9417`. Khác biệt có chủ đích với `TableImporter`: script đổi U+00A0 trong 7 tên thành dấu
cách, `TableImporter` giữ nguyên (test so tên sau khi chuẩn hóa khoảng trắng).

#### Review trước phát hành (15/11/2026)

Đã soát lại toàn bộ thay đổi v1.1.0, 15 điểm, đã sửa hết:
- Popup không lấy focus phím (`FLAG_NOT_FOCUSABLE`): máy quét wedge vẫn gõ vào ô quét của màn hình
  chính, mã mới đóng popup và hiện kết quả mới; Back đóng popup. Bỏ cơ chế gom phím trong popup.
- Đổi kho khi đang tải tồn: số của kho cũ bị bỏ (trước và sau khi gọi), không hiện nhầm sang kho mới.
- Làm mới tồn thất bại: giữ số cũ nhưng ghi "(chưa làm mới được, số lúc HH:mm:ss)" màu cam.
- Khung sản phẩm lúc "ĐANG TRA…" không mở popup của mã trước; quét dồn khi mạng chậm không gọi tồn
  cho kết quả đã bị thay; activity đã đóng thì bỏ kết quả về muộn.
- Khóa Circa / mã kho: chỉ giữ ký tự ASCII in được (dán khóa có xuống dòng không làm crash luồng mạng);
  lỗi runtime khi gọi Circa thành thông báo. Giá trị `null` trong QR cài đặt không thành chuỗi "null".
- Mất mạng ở bước Circa thì không gọi tiếp Buymed (tránh chờ timeout lần hai); thông báo timeout ghi
  đúng "Circa không phản hồi kịp" thay vì "API".
- Chi tiết SP lỗi 404 thì 10 phút sau mới hỏi lại (trước đó gọi lại mỗi lần quét).
- Tồn rất nhỏ so với đơn vị dán tem ghi "30 viên (< 0,1 hộp)" thay vì "≈ 0 hộp".
- Ảnh thu về đúng ~720 px (trước có thể gấp đôi), cache ≤ 1/8 heap và ≤ 8 MB.
- Cài đặt → Chọn kho: chặn khi ô khóa trống; sau khi chọn kho nạp lại khóa đã lưu vào form.
- Chọn kho: khóa không thấy kho nào thì báo rõ + THỬ LẠI; không tải lại mỗi lần quay về; nút MỞ CÀI
  ĐẶT quay lại Cài đặt thay vì mở chồng màn hình thứ hai.
- Bỏ field/hàm thừa (`productIdForCode`, mã/dạng bào chế/available không dùng).

Khóa ký `signing/rfidtag-release.jks` **không có trong repo** (repo public). Người dùng giữ bản
duy nhất; phải chép vào `signing/` trước khi build release, nếu không APK mới sẽ không cài đè được
lên bản đã cài. Alias `rfidtag`, mật khẩu đang để mặc định trong `app/build.gradle` và `build_apk.sh`
(xem backlog B5).

### 2b. Thử v1.1.0 trên PDA (16/11/2026) và v1.1.1 (versionCode 4)

Người dùng cài v1.1.0 lên CT48 và chụp màn hình (thư mục `UI_PDA/`, **không commit**: có tên kho, số
tồn, mã PO). Kết quả trên máy thật:
- Chọn kho Circa, quét QR thật: mã dạng mới `B51A1B510CC550000000151E` (24 ký tự hex, không theo mẫu
  timestamp + machine) tra qua Circa trong ~0,6 s → SP 6673, có lô/HSD, tem gập/hộp; mã
  `1764138802830C35` lần 2 lấy từ cache trong 9 ms. Tồn kho và đổi đơn vị đúng ("166 viên ≈ 1,7 hộp",
  "2.400 viên ≈ 2,2 hộp"). Popup có ảnh (6 ảnh), quy cách, số đăng ký, tồn theo vị trí và lô.
- Máy quét đưa được mã vào app (chưa rõ qua wedge hay broadcast).

Lỗi thấy trên ảnh và cách sửa ở v1.1.1:
- **Lịch sử không hiện:** trên 480×800, thẻ loại tem + khung sản phẩm + bộ đếm chiếm hết màn hình,
  `ListView` lịch sử (`layout_weight=1`) còn 0 px. Sửa: thẻ loại tem, khung sản phẩm, bộ đếm chuyển
  thành **header của `ListView`** (`res/layout/main_header.xml`), cả vùng dưới ô quét cuộn được; mỗi
  lần quét (lúc "ĐANG TRA…" và khi có kết quả) tự cuộn về đầu. Dòng "Chạm để xem ảnh và tồn kho ›"
  thay bằng dấu `›` bên phải khung (giống dòng lịch sử), thẻ loại tem bớt đệm, để dòng lịch sử đầu
  tiên lộ ra dưới màn hình.
- **Popup hiện tồn kho cũ:** mở popup lúc 23:22 vẫn thấy số "cập nhật 20:56". Sửa: mở popup mà tồn
  cũ hơn `Resolver.STOCK_TTL_MS` (60 s) thì tự lấy lại (không ép, vẫn dùng cache 60 s).
- Dòng "Nguồn" có hai con số ("Circa (599 ms) · đã lưu cache · 609 ms") → bỏ số ở giữa, chỉ giữ tổng.
- Popup: nhãn "Mã QR:" bị đổi sang font monospace cùng giá trị → chỉ giá trị dùng monospace
  (`TypefaceSpan`). Số lượng từng lô thêm đơn vị ("66 viên").
- Chữ bị cắt: gợi ý ô quét "Quét QR hoặ…" → "Quét mã QR"; dòng dữ liệu trên header "Dữ liệu gốc
  15/11…" → "gốc 15/11/2026" (`ProductRepository.shortSourceLabel`, màn Cài đặt vẫn ghi đầy đủ).

Đã chạy: biên dịch toàn bộ, quét `invokedynamic` (không có), 21/21 test JUnit; APK
`dist/rfid-tem-check-1.1.1.apk` build trên Windows (mục 7e), ký v1+v2 khóa release, chứng chỉ khớp
`2441b374…`, lề 4 byte đúng, SHA-256 `cd23097b…8076`. **Chưa chạy 1.1.1 trên PDA**: cần xem cuộn lịch
sử, chạm dòng lịch sử (vị trí đã trừ header), nút XÓA LỊCH SỬ, khung sản phẩm, và wedge vẫn gõ vào ô
quét sau khi cuộn.

### 2c. v1.2.0 (versionCode 5, 17/11/2026): gọn giao diện + Tồn NW (Nextwaves)

Yêu cầu người dùng (kèm ảnh `UI_PDA/`), và lựa chọn của họ khi được hỏi:
- Hàng quét: bỏ **TRA** (máy quét tự gửi Enter; bàn phím mở bằng ABC có phím Go) và **CAM**; chỉ giữ
  **ABC**, ô và nút cao 40 dp. `CameraScanActivity` vẫn còn trong code + manifest nhưng không có nút
  mở (muốn bật lại: thêm nút gọi `startActivityForResult` và xử lý `EXTRA_TEXT` như bản 1.1.1).
- Thẻ loại tem 24sp / dòng "Dán tem trên" 14sp, đệm nhỏ (trước 30sp/17sp).
- Khung sản phẩm: tên (2 dòng, dấu `›` bên phải) → `ID: … QR: …` → `Lô: … HSD: …` → `SKU: …` →
  `Tồn POS: …` → `Tồn NW: …`. Nhãn và giá trị nối bằng NBSP để khi xuống dòng không tách nhãn khỏi
  giá trị; mã QR dạng 24 ký tự hex tự xuống dòng riêng. Vị trí SKU (sau Lô·HSD) do agent chọn —
  người dùng chỉ nói "thêm SKU".
- Bỏ dòng "Nguồn: …" ở màn chính và popup (`LookupResult.source` vẫn được tính, chỉ không hiện).
- "Tồn kho" → **"Tồn POS"** (màn chính, popup, dòng lịch sử "POS … · NW n thẻ").
- **Tồn NW** = số thẻ EPC còn tồn của sản phẩm trong kho Nextwaves (NW) tương ứng: `NextwavesClient`
  (thuật toán sổ kho của brief NW, `docs/API.md` mục C), `Resolver.fetchNw` (cache 60 s theo kho NW +
  SP; SP không có trên NW hỏi lại sau 10 phút), executor riêng `MainActivity.nwNet` để NW chậm (nhiều
  call, có thể retry 429) không chặn Tồn POS hay lần quét sau. Popup: "Tồn NW: 31 thẻ · 93 cái", dòng
  phụ "Nextwaves Lumina · cập nhật … · khớp tổng NW" hoặc "Chưa khớp: NW ghi X trên thẻ, đếm sổ kho ra
  Y", số chưa gắn thẻ; LÀM MỚI làm mới cả POS lẫn NW.
- Khóa NW: brief yêu cầu chỉ để ở server, nhưng app không có backend → app gọi thẳng NW. Người dùng
  tạo khóa riêng cho APK và chọn (17/11/2026) **nhúng lúc build, không lên GitHub**:
  - Khóa nằm trong `app/src/main/java/com/buymed/rfidtag/BuiltinKeys.java` (gitignored):
    `public final class BuiltinKeys { public static final String NW_KEY = "nwc_pk_…:nwc_sk_…"; }`.
    `Settings.builtinKey` đọc bằng reflection, nên thiếu file (CI, clone mới) vẫn biên dịch; khi đó
    không có khóa sẵn. Máy dev mới: xin khóa từ người dùng, tạo lại file này. Bản sao khóa dạng text ở
    `.build-cache/nw_key.txt` (gitignored) trên máy build hiện tại.
  - Thứ tự dùng: khóa nhập tay / quét QR (`nwKey` trong `RFIDCFG`, ô trong Cài đặt và
    `tools/config_qr.html`) → khóa có sẵn trong app. Ô Cài đặt để trống khi dùng khóa có sẵn (không
    hiện khóa lên màn hình); dòng trạng thái ghi nguồn khóa.
  - APK build trên máy chứa khóa → `dist/*.apk` đã gitignore từ v1.2.0 (1.0.0–1.1.1 vẫn được theo dõi,
    không có khóa). Chép APK qua USB. APK từ CI không có khóa (không có `BuiltinKeys`) → dùng QR.
  - `minifyEnabled false`; nếu bật R8 phải giữ `BuiltinKeys` (chỉ được gọi qua reflection).
- Kho NW: người dùng chọn **tự khớp theo tên kho Circa** (LUMINA → Lumina, FLORITA → Florita); kho
  khác nhập UUID trong Cài đặt / QR (`nwWarehouseId`), không có thì hiện "kho này chưa nối kho
  Nextwaves".

Đã chạy: biên dịch cả khi **có** và **không có** `BuiltinKeys.java`, quét `invokedynamic` (không
có), **29/29 test** (21 `LogicTest` + 8
`NextwavesTest`: khớp kho, parse sản phẩm/summary/EPC, thuật toán sổ kho gồm chia đều cho nhiều EPC,
xuất kho, bán lẻ một phần, kho khác, lật trang, mảng trần, làm tròn; thông báo lỗi 401/429/500/HTML;
thiếu lớp khóa không crash).
Test file Excel thật **bị bỏ qua** vì `loai_tem_rfid_global_san_pham.xlsx` không còn trong Downloads
(dữ liệu đóng gói không đổi từ 1.1.0).

**NW thật, khóa của người dùng (17/11/2026 ~00:15)** — `NextwavesClient` trên JVM, cả 8 dòng bảng test
của brief khớp, `epcQuantity == rfidStock`, chưa cần tra từng EPC: 1467 Florita 1 thẻ · 1.104 viên;
1467 Lumina 0; 1890 Florita 10 · 10 viên; 10871 Lumina 31 · 93 cái; 2013079 Lumina 146 · 1.460 cái;
1066747 Lumina 80 · 800 cái; 93933 Lumina 150 · 150 que; 999999999 không có trên NW. Thêm 6673 Lumina
(SP quét trên PDA) 1 thẻ · 100 viên. 0,2–0,9 s mỗi SP (từ laptop). Khóa giả → 401 + thông báo.

APK `dist/rfid-tem-check-1.2.0.apk` (có khóa NW, **không commit**) ký khóa release, chứng chỉ khớp.
**Chưa**: chạy trên PDA (giao diện mới, Tồn NW qua mạng kho).

### 2d. v1.2.1 (versionCode 6, 17/11/2026): tên sản phẩm bị cắt

Ảnh `UI_PDA/Screenshot_20261117-003148.png` (1.2.0 trên CT48): tên 2 dòng "Bao Cao Su Her Feel Siêu
Mỏng 003 Medevice 3S (H/3c)" bị đẩy xuống và mất nửa dưới dòng 2. Nguyên nhân: tên và dấu `›` (24sp)
chung một `LinearLayout` ngang với `baselineAligned` mặc định và gravity top → tên bị dịch theo
baseline của `›`, còn chiều cao hàng không tăng theo. Sửa (`main_header.xml`):
- Tên một hàng riêng, toàn chiều ngang, tối đa **3 dòng**, `lineSpacingExtra` 2 dp (dấu tiếng Việt).
- Đường kẻ mảnh ngăn tên với các dòng mã (ID·QR, Lô·HSD, SKU).
- Tồn POS + Tồn NW trong ô nền nhạt (`bg_image`), dấu `›` căn giữa dọc bên phải ô, hàng đặt
  `baselineAligned="false"`; ô ẩn khi không có dòng tồn nào (tra lỗi).
Các hàng ngang khác (lịch sử, header, bộ đếm, đầu popup) dùng `gravity="center_vertical"` nên không
bị dịch theo baseline.

Đã chạy: biên dịch, 29/29 test, aapt2 link layout mới; APK `dist/rfid-tem-check-1.2.1.apk` (có khóa NW,
không commit) ký khóa release, chứng chỉ khớp, đã chép vào `Download` của PDA. **Chưa** xem trên PDA.

### 2e. v1.3.0 (versionCode 7, 22/11/2026): tìm theo product ID + lịch sử tồn kho

Yêu cầu người dùng (v1.2.1 đã ổn trên PDA): ô tìm product_id, giao diện như khi quét QR nhưng trả theo
từng lô-date / SKU, quan trọng nhất là Tồn POS và Tồn NW; và xem lịch sử tồn kho của product trong 1
tháng gần nhất (kèm capture `pos.v2.circa.vn/danh-sach-ton-kho`, không commit). Lựa chọn của họ khi
được hỏi: nút TÌM ID cạnh ABC (không làm màn hình riêng); lịch sử dạng tóm tắt + từng giao dịch.

- **TÌM ID** (`MainActivity.setFindMode`): ô quét chuyển sang bàn phím số, gợi ý "Nhập product ID",
  nút đổi thành HỦY; gửi xong (hoặc có mã quét tới, bấm HỦY / ABC / Back) thì trở về chế độ quét. Gõ số
  vào ô quét qua ABC vẫn tra được như trước. Trong chế độ này máy quét kiểu wedge chỉ gõ được chữ số
  vào ô → vì vậy chế độ tự thoát sau một lần tìm; broadcast không bị ảnh hưởng.
- **Theo lô** (`LookupResult.byProductId`, `CircaClient.lotRows`, `MainActivity.renderLots`): chỉ với
  kết quả tra theo product ID (gõ tay hoặc QR có `p=`); mỗi dòng = một lô ở một vị trí của một SKU, bỏ
  dòng tồn 0, HSD gần nhất trước, tối đa 10 dòng trên màn chính (popup có đủ). HSD tách từ đuôi
  `lot_date` (`splitLot`). Quét QR thường giữ nguyên một dòng Lô · HSD của chính mã đó.
- **Tồn NW vẫn theo sản phẩm**, không theo lô (sổ kho NW không có lô).
- **Lịch sử tồn kho** (`CircaClient.history/parseHistory/historyView`, `Resolver.fetchHistory`,
  `StockHistoryDialog`, executor riêng `MainActivity.histNet`): nút "LỊCH SỬ TỒN KHO 30 NGÀY" dưới ô
  tồn (mọi kết quả có sản phẩm) và nút LỊCH SỬ trong popup. Tồn đầu kỳ = tồn hiện tại − tổng có dấu
  các giao dịch trong 30 ngày; Nhập/Xuất chỉ tính giao dịch ra vào kho, các bước nội bộ vẫn liệt kê
  (ghi "nội bộ", số màu xám); nếu nội bộ không triệt tiêu thì hiện thêm dòng "Chuyển nội bộ chưa
  khớp". Cache 60 s theo kho + SP. Popup không lấy focus phím như popup chi tiết; quét mã mới đóng nó.
  401/403 ở endpoint này (sau khi tồn kho gọi được) → "Khóa API Circa không xem được lịch sử tồn kho".
- Gợi ý ô quét rút thành "Quét mã QR" (ô hẹp hơn vì thêm nút).
- **`tools/build_win.sh` + `tools/ApkSign.java`** (backlog B7): đường build Windows của mục 7e nay nằm
  trong repo — aapt2 → javac → quét `invokedynamic` → JUnit → D8 → gộp dex, ký v1+v2, verify, so chứng
  chỉ release, kiểm lề 4 byte. `tools/build_win.sh test` chỉ biên dịch + test. Phiên bản đọc từ
  `build_apk.sh` và báo lỗi nếu `app/build.gradle` khác.

Đã chạy (22/11/2026, Windows): biên dịch toàn bộ (có `BuiltinKeys.java`), không có `invokedynamic`,
**37/37 test** (21 `LogicTest` + 8 `NextwavesTest` + 8 `StockHistoryTest`); test đối chiếu **phản hồi
thật trong capture** (`-Dcirca.history=…`): 45 giao dịch SP 4751, tổng có dấu = 29 = tồn hiện tại, nội
bộ = 0, mọi `lot_date` tách được HSD, mọi `type` có nhãn. APK `dist/rfid-tem-check-1.3.0.apk` (có khóa
NW, không commit) ký khóa release, chứng chỉ khớp `2441b374…`.

**Chưa chạy / chưa kiểm:**
- **Gọi thật `/v1/inventory/history`:** token phiên trong capture đã hết hạn (401, cả tồn kho lẫn lịch
  sử), không có khóa `ck_u_` trên máy build → chưa có lần gọi thật nào từ code của app, và **chưa biết
  khóa `ck_u_` có quyền không**. Thử đầu tiên trên PDA; nếu báo "không xem được lịch sử" thì xin Circa
  cấp quyền hoặc tìm endpoint khác.
- Sản phẩm hết tồn (không còn dòng SKU để lấy `seller_code`): app thử `seller_code` rỗng, chưa biết
  API trả gì.
- Toàn bộ giao diện mới trên PDA: nút TÌM ID + bàn phím số, khối "Theo lô" trên 480×800, popup lịch
  sử (cuộn danh sách, LÀM MỚI, Back), mở lịch sử rồi quét mã mới.
- ~~Biên dịch khi **không có** `BuiltinKeys.java`~~ — đã chạy 24/11/2026 (javac toàn bộ trừ file
  đó + 37/37 test trên các lớp vừa biên dịch); chưa dựng APK không khóa, CI sẽ làm khi push.

### 2f. v1.4.0 (versionCode 8, 24/11/2026): tự nối kho NW theo POS + danh sách EPC

Yêu cầu người dùng (v1.3.0 đã ổn trên PDA; họ gọi bản này là "v0.1.4"): chọn POS xong thì Tồn NW tự
chạy, không phải nhập UUID kho NW (kèm bảng POS → warehouseId: 21 kho, sau đó bổ sung 4 kho); và tại
"Tồn NW: n thẻ" trong popup có nút thả xuống danh sách EPC/UID.

- **Bảng kho** `NextwavesClient.WAREHOUSES` (mã POS, tên kho, UUID; 25 dòng). Thứ tự tìm kho NW
  (`Settings.nwWarehouseId`): (1) bảng theo **mã POS** (`store_code`) → (2) bảng theo **tên kho** (trùng
  cả tên, bỏ dấu / hoa thường; bản cũ khớp "có chữ LUMINA") → (3) kho đã **tự tìm trên NW** cho đúng
  `store_id` này (`nw_warehouse_found`) → (4) **UUID nhập tay**. Thay đổi hành vi: UUID nhập tay không
  còn đè lên kho tự khớp — PDA của người dùng đang lưu UUID Tam Viet, giữ thứ tự cũ thì đổi POS vẫn
  đếm thẻ ở Tam Viet.
- **Tự tìm trên NW** (`Resolver.findNwWarehouse`, chạy trong `fetchNw` khi bước 1–2 không ra):
  `GET /warehouses` (khóa public gọi được), bỏ kho `transit` / đã đóng, khớp tên với kho Circa, lưu
  theo `store_id`. Danh sách giữ trong phiên; không khớp thì 10 phút sau (hoặc bấm LÀM MỚI) mới hỏi
  lại. Không ra và không có UUID nhập tay → "không tìm thấy kho Nextwaves trùng tên <kho>". Nhờ vậy
  kho mở sau này không cần build lại APK, miễn tên trên NW trùng tên trên Circa.
- **Danh sách EPC** (`EpcStock.epcs`, `Ledger.inStock`): lấy từ chính sổ kho đã tải để đếm, **không
  thêm lần gọi nào**; khi phải tra từng thẻ (bước 4) thì là các thẻ `active`, số lượng = `baseQuantity`.
  Sắp theo mã EPC. Popup (`ScanDetailDialog.renderEpcs`, `dialog_scan.xml`): nút "DS THẺ ▾" / "ẨN THẺ ▴"
  bên phải dòng Tồn NW, chỉ hiện khi có ≥ 1 thẻ; mỗi dòng `1.  <EPC> · 3 cái`; tối đa 300 dòng rồi
  "… còn n thẻ nữa"; trạng thái mở giữ khi LÀM MỚI. Màn chính không đổi.
- "UID": `/integrations/circa/epcs/{epc}` trả `unitUid` trùng với EPC (mẫu thử) nên chỉ hiện một mã.
  Lô / HSD / đơn vị từng thẻ **chưa làm** (1 call mỗi thẻ; mẫu thử trả `lot`, `expiry` = null).
- Nhãn kho NW trong popup và Cài đặt: tên kho ("TAM VIET") thay cho "7b9fde8f…"; dòng trạng thái ở Cài
  đặt ghi cách nối (mã POS / tên kho / tự tìm trên Nextwaves / UUID nhập tay).

Đã chạy (24/11/2026, Windows): biên dịch có và **không có** `BuiltinKeys.java`, không có
`invokedynamic`, **40/40 test** (21 `LogicTest` + 11 `NextwavesTest` + 8 `StockHistoryTest`; mới: khớp
theo mã POS / tên, bảng 25 kho không trùng và đúng dạng, `parseWarehouses` + khớp tên, danh sách EPC
từ sổ kho). APK `dist/rfid-tem-check-1.4.0.apk` (có khóa NW, không commit) ký khóa release, chứng chỉ
khớp `2441b374…`, SHA-256 `16515131…bbe14`.

**NW thật** (`NextwavesClient` trên JVM, khóa trên máy build): `warehouses()` trả 25 kho mở, **25/25
dòng của bảng khớp cả tên lẫn UUID**, không kho nào trên NW nằm ngoài bảng. Danh sách EPC = số thẻ và
tổng = `rfidStock` ở cả 5 lần thử: 10871 Lumina 31 thẻ / 93 cái; 10871 Tam Viet 30 / 90; 2013079 Lumina
146 / 1.460; 1467 Florita 1 / 1.104 viên; 10871 Urban 0. 0,1–0,3 s mỗi SP.

**Chưa chạy / chưa kiểm:**
- Trên PDA: đổi qua vài POS xem Tồn NW tự chạy (kể cả khi ô UUID trong Cài đặt còn lưu Tam Viet); nút
  DS THẺ trên 480×800, danh sách dài (146 thẻ), quét mã mới khi danh sách đang mở.
- Nhánh "tự tìm trên NW" khi chạy trong app: mọi kho NW hiện có đều đã nằm trong bảng nên chưa có kho
  thật nào đi qua nhánh này; mới test phần parse + khớp tên và lần gọi `/warehouses`.
- Thứ tự ưu tiên trong `Settings.nwWarehouseId` không có unit test (`Settings` cần `Context`).
- Danh sách EPC ở nhánh tra từng thẻ (bước 4): không có SP nào đang lệch sổ để thử thật.
- Giả định `store_code` của Circa đúng dạng `POS0059` (theo nhãn "POS0059 · CIRCA TAM VIET" trên ảnh
  PDA); nếu khác thì vẫn khớp được theo tên.

### 2g. v1.4.0 bổ sung (24/11/2026): cấu hình tem lấy từ Circa + màn Quản lý tem RFID

Yêu cầu người dùng trước khi QA 1.4.0 (vẫn versionCode 8, chưa ai cài bản 2f): (1) làm trên PDA màn
`admin.v2.circa.vn/quan-ly-product-tag` (tìm product → "Loại tem RFID" + "Đơn vị RFID" → Lưu, theo
Global hoặc Client 1); (2) "Loại tem" / "Đơn vị" trong app đang lệch Circa (2009922: local ghi tem
gập · hộp, Circa là tem gập · lốc) → người dùng chọn **lấy trực tiếp từ Circa**. API lấy từ file
capture trang admin của người dùng (MCP Circa không có operation nào về tem RFID); chi tiết `docs/API.md`.
Người dùng xác nhận khóa Circa trên PDA có quyền ghi.

- **Khi quét** (`Resolver.effectiveTagConfig`, gọi ngay trong `resolve` để màu thẻ + tiếng bíp đúng từ
  đầu): đọc cấu hình **Client** của SP; chưa có loại tem thì đọc **Global**. Có → `tagType`, `rfidUnit`,
  `status` theo Circa, `tagSource` = "Circa · Client 1" / "Circa · Global"; nếu local ghi khác thì
  `localTag` (popup: dòng "Dữ liệu local ghi"). Cache 10 phút theo `clientId/productId`; LÀM MỚI trong
  popup đọc lại (`Extra.tag`); lưu ở màn TEM thì xóa cache của SP (`tagChanged`) và màn chính tự làm
  mới khi quay lại. Timeout ngắn (3 s nối / 4 s đọc).
- **Dự phòng local** như trước khi: tắt online / không có khóa; mất mạng hoặc Circa 5xx (30 s sau mới
  hỏi lại); khóa bị 401/403 (không hỏi lại tới khi đổi khóa / kho); Circa chưa cấu hình ở cả hai phạm
  vi (kèm cảnh báo). Thêm tối đa 2 lần gọi cho mỗi SP mới trong 10 phút — đánh đổi người dùng chọn.
- **Màn Quản lý tem RFID** (`TagConfigActivity`, `activity_tag_config.xml`): vào bằng nút **TEM** ở
  hàng ô quét màn chính, hoặc **SỬA CẤU HÌNH TEM ›** trong popup (mở sẵn SP). Phạm vi `CLIENT n` |
  `GLOBAL` (Global chỉ hiện khi `client_id` = 1, như trang admin), dải màu riêng. Ô nhập: số → product
  ID; mã QR → `Resolver.resolve`; chữ → tìm theo tên (`/v1/product`, tối đa 20 kết quả). Ô chọn lớn
  cho loại tem và từng đơn vị (ghi quy đổi "1 lốc = 4 hộp"); dòng "Sẽ đổi: Tem gập → Tem thường · lốc →
  hộp"; LƯU chỉ bật khi có thay đổi và đủ loại tem + đơn vị; Global hỏi lại trước khi lưu; đổi SP /
  phạm vi / thoát khi chưa lưu thì hỏi. Lưu xong con trỏ về ô quét để làm SP tiếp.
- `X-Circa-App`: trang admin gửi `admin`, app gửi `pos`. Chưa biết khóa API cần giá trị nào ở các
  endpoint này → `CircaClient.tagRequest` gọi `pos`, bị 403 thì thử lại một lần với `admin`.
- Không làm: danh sách toàn bộ SP phân trang, Export / Import Excel của trang admin.

Đã chạy (24/11/2026, Windows): `tools/build_win.sh` — không `invokedynamic`, **51/51 test** (40 cũ + 11
`TagConfigTest`: parse Global / Client / chưa cấu hình / kế thừa Global, body PUT đúng từng trường như
capture, quy đổi đơn vị, dòng thay đổi, Client thắng Global, áp cấu hình lên kết quả quét, parse tìm
kiếm). APK `dist/rfid-tem-check-1.4.0.apk` ký khóa release, chứng chỉ khớp `2441b374…`, SHA-256
`82ad1a60…634823` (thay bản `16515131…` của mục 2f).

**Chưa chạy / chưa kiểm — tất cả phần này chưa có lần gọi Circa thật nào:**
- Khóa `ck_u_` có gọi được 2 API list và 2 API PUT không, và với `X-Circa-App` nào.
- Danh sách Client trả gì cho SP chưa có cấu hình riêng (kế thừa Global kèm `rfid_config_scope:
  GLOBAL`, hay rỗng) — code xử lý cả hai, chưa thấy phản hồi thật.
- `/v1/product?query=name_or_id=` với khóa API (tìm theo tên).
- Toàn bộ giao diện màn TEM trên 480×800; máy quét (wedge / broadcast) trong màn này; hộp thoại hỏi
  khi có thay đổi chưa lưu.
- Thử trên PDA: quét 2009922 → phải ra "TEM GẬP · LỐC", popup ghi "Nguồn cấu hình tem: Circa · …";
  TEM → 2009922 → đổi rồi đổi lại ở Client 1 và Global, đối chiếu trang admin.

**Gọi Circa thật (24/11/2026 tối, khóa `ck_u_` có quyền ghi do người dùng đưa, lưu ở
`.build-cache/circa_key.txt`, gitignored):** `/v1/authz/me` cho thấy khóa có `product_rfid.view /
manage / master_manage`. Bằng `CircaClient` trên JVM, `X-Circa-App: pos` (không cần `admin`), có và
không có `X-Store-Id`: 2 API list trả 200; **lưu 2009922 sang Tem thường · hộp rồi trả lại Tem gập ·
lốc ở cả Client 1 và Global đều 200 và đọc lại thấy đổi đúng** (người dùng cho phép; dữ liệu đã về
như cũ). Danh sách Client của 2009922 trả `rfid_config_scope: CUSTOMER`. Tìm theo tên
(`/v1/product`) trả 400 "X-Store-Id is required" khi chưa chọn kho, 200 khi có.

**Phản hồi từ PDA (ảnh 20:46 24/11):** người dùng báo sửa không lưu được, dữ liệu vẫn như cũ; ảnh cho
thấy thẻ sản phẩm nền xanh đậm chữ không đọc được (`bg_card` → đổi sang `bg_panel`) và vùng cuộn quá
thấp (đã thu gọn các hàng cố định). API lưu chạy đúng với khóa mới nên **nghi PDA còn dùng khóa cũ
("Người xem") → PUT bị 403**; dải lỗi giờ ghi rõ "✗ CHƯA LƯU ĐƯỢC (HTTP 403)". Chưa xác nhận.

**Lỗi che thông báo (tìm ra 21:10 24/11):** người dùng cài bản sửa, vẫn "bấm LƯU không có gì xảy ra"
(ảnh 21:01, SP 147665). Nguyên nhân phía app: khi lưu lỗi, `renderEditor()` vẽ lại dòng vàng "Sẽ đổi: …"
đè ngay lên dải đỏ báo lỗi → màn hình y như chưa bấm. Đã sửa (`saveError` giữ dải đỏ tới khi chọn lại).
**Lý do Circa từ chối lệnh lưu từ PDA vẫn chưa biết** — bản mới sẽ hiện mã HTTP + lý do. Cùng lúc, theo
yêu cầu người dùng, đã lưu từ máy build (code của app, cùng khóa): 147665 Client 1 Tem gập → **Tem
thường** · gói, HTTP 200, đọc lại đúng → đường API không lỗi với khóa này.

**Kiểm lại 01/12/2026 (máy build, chưa có phản hồi mới từ PDA):** `tools/build_win.sh test` 51/51;
`dist/rfid-tem-check-1.4.0.apk` (21:07 24/11, SHA-256 `82ad1a60…634823`) có chuỗi báo lỗi của bản sửa
`saveError`. `.build-cache/circa_key_qr.png` giải mã ra `RFIDCFG:{"circaKey":…}` đúng khóa trong
`.build-cache/circa_key.txt`; khóa đó vẫn gọi được `/v1/authz/me` (200, đủ `product_rfid.view / manage
/ master_manage`). Đọc lại Circa: 147665 Client 1 đang là **Tem gập · gói** — khác lần lưu từ máy build
tối 24/11 (Tem thường · gói), tức là sau đó có người đổi lại (PDA hay trang admin thì chưa biết);
2009922 vẫn Tem gập · lốc ở cả hai phạm vi. Việc còn lại vẫn là A0d: cài bản 21:07, quét QR khóa ở màn
chính, vào TEM lưu thử và đọc dải đỏ nếu lỗi. README đã cập nhật theo 1.3.0 / 1.4.0; `.gitignore` thêm
`UI_PDA/` và `New folder/` (ảnh chụp PDA).

### 2h. v1.5.0 (versionCode 9, 01/12/2026): đồng bộ Global 24 giờ + Parent QR

Yêu cầu người dùng (01/12/2026): (1) thay vì cập nhật file lên PDA, đồng bộ dữ liệu của trang
`admin.v2.circa.vn/quan-ly-product-tag?scope=global` mỗi 24 giờ; (2) khi quét QR, hiện thêm
**Parent_QR** — mã gốc dùng để map UID với EPC: mã `thuocsi.vn/qr/…` chính là Parent QR (tem thuocsi
chỉ gen một lần), mã `qr.v2.circa.vn/item/…` phải tra vì có thể in lại từ một QR gốc; lệnh tra nằm
trong public docs của Nextwaves. Kèm tài liệu Buymed "API mapping tem RFID" (2 API ghi nhận EPC —
**app không gọi**, chỉ dùng để hiểu luồng; file ở Downloads của người dùng, không commit).

**Đồng bộ Global** (`GlobalSync` logic thuần + `SyncManager` chạy nền, `docs/API.md` mục A):
- Bước 1, danh mục: `GET /v1/product/products?limit=100&cursor=…` (id + tên, ~500 byte / SP; API của
  trang admin `/v1/product` nặng ~20 KB / SP nên không dùng). Trang đầu kèm `include_total=true`; **chỉ
  đi hết danh mục (~730 lần gọi) khi tổng số SP khác lần trước, hoặc đã 7 ngày** — đây là cách tìm SP mới
  và tên mới.
- Bước 2, cấu hình: `POST /v1/product/admin/rfid-tag-types/list` với 500 id một lần (~150 lần gọi,
  ~1,2 MB JSON mỗi lần) cho mọi id đang có + id mới → `type_tag`, `rfid_unit_name`.
- Tất cả hoặc không: lỗi giữa chừng (mạng, 5xx thử lại 3 lần; 401/403 dừng ngay) thì bảng giữ nguyên.
  Xong thì ghi `filesDir/products.tsv.gz` + file đánh dấu `products.synced` (nhãn "Đồng bộ từ Circa
  (Global) …", header màn chính "Circa dd/MM") và đổi bảng trong RAM; quét vẫn chạy trong lúc đồng bộ.
- Lịch: màn chính hỏi "đến hạn chưa" 5 giây sau khi mở và mỗi 10 phút (PDA để app mở cả ngày, không
  dùng JobScheduler / WorkManager): bật tự đồng bộ + online + có khóa Circa + có mạng + đã 24 giờ từ
  lần thành công + 1 giờ từ lần thử hỏng. Header hiện "… SP · đồng bộ 35%". Cài đặt: ô chọn "Tự đồng
  bộ … mỗi 24 giờ" (mặc định **bật**, lưu ngay), dòng trạng thái, nút "Đồng bộ từ Circa ngay" / "Dừng
  đồng bộ". Nhập file tay vẫn được nhưng lần đồng bộ sau sẽ ghi đè; "Dữ liệu gốc" xóa cả file đánh dấu.
- SP có trong bảng nhưng Circa không trả về: giữ như cũ. SP Circa đã xóa không bị xóa khỏi bảng.
- Khi quét online, loại tem vẫn đọc trực tiếp Client → Global như 1.4.0; bảng đồng bộ là dự phòng lúc
  mất mạng / Circa lỗi (và là thứ dòng "Dữ liệu local ghi" so sánh).

**Parent QR** (`NextwavesClient.labelRun`, `Resolver.fetchParent`, `MainActivity.loadParent`):
- `GET /printing/labels/generations/{code}` của Nextwaves (1 lần gọi, không cần kho): trả `parentQr`
  và `children[] {unitUid, mapped, epc, tagStatus}`. `code` là mã trần, cả URL, mã con, mã cha hoặc
  chính EPC đều được. 404 `CIRCA_LABEL_GENERATION_NOT_FOUND` = NW chưa có lần in nào cho mã đó.
- Màn chính: dòng `Parent QR: …` dưới dòng ID · QR (đang tra… / chưa có trên Nextwaves / lỗi). Popup:
  "Parent QR", "UID" + "EPC" của chính tem đó (gộp "UID = EPC" khi QR của tem chính là EPC; "chưa gắn
  thẻ" khi tem đã in nhưng chưa nhập kho), "Lần in của Parent QR: 12 tem · 12 đã gắn EPC".
- `QrParser.Parsed.thuocsi`: host đúng `thuocsi.vn` (hoặc `*.thuocsi.vn`) → `parentQr` = chính mã,
  `parentSelf`, không gọi NW. Mã trần (gõ tay / không có link) coi như chưa biết → hỏi NW.
- Executor riêng `parentNet` (không chờ sau việc đếm thẻ). Cache theo mã trong phiên; mã NW chưa có
  hoặc tem chưa gắn EPC hỏi lại sau 10 phút; LÀM MỚI trong popup hỏi lại ngay. Mã không tra ra sản phẩm
  (lỗi) thì không hỏi Parent QR.

Đã chạy (01/12/2026, Windows): `tools/build_win.sh` — không `invokedynamic`, **66/66 test** (51 cũ + 9
`GlobalSyncTest` + 6 `ParentQrTest`). APK `dist/rfid-tem-check-1.5.0.apk` (có khóa NW, không commit) ký
khóa release, chứng chỉ khớp `2441b374…`, SHA-256 `af42918b…517fa1`.

**Gọi thật bằng code của app trên JVM (khóa trên máy build, chỉ đọc):**
- Parent QR: `B51A217125B970000000266B` (mã trên ảnh PDA của người dùng, SP 1586) → `1796096258159B924`,
  UID = EPC; `1794363702000C11` → `1792663313190C187`, EPC `E280691500005029AFE121CF`, 12 tem · 12 đã
  gắn; hỏi bằng chính mã cha cũng ra; `1791448234209AA1` (ví dụ thuocsi trong tài liệu) và mã bịa →
  "chưa có trên Nextwaves"; khóa giả → 401 + thông báo. 0,1–0,8 s mỗi mã.
- Đồng bộ đầy đủ từ `assets/products.dat`: 878 lần gọi, **239 giây**, 73.077 SP hỏi / 73.077 trả về;
  8.402 SP đổi (8.252 thường → gập, 16 gập → thường, 41 mới cấu hình, 93 chỉ đổi đơn vị), 683 SP mới,
  715 SP đổi tên. Sau đồng bộ: thường 34.488 · gập 29.413 · chưa cấu hình 9.176. Chạy lại không đi danh
  mục với heap giới hạn 64 MB: xong, ~33 MB. 2009922 từ "tem gập · hộp" thành "tem gập · lốc" (đúng
  điều người dùng báo lệch ở mục 2g).

**Chưa chạy / chưa kiểm:**
- **02/12/2026: người dùng cài 1.5.0 lên PDA và báo "done, đạt"** — không kèm chi tiết từng mục
  (thời gian đồng bộ lần đầu, ảnh màn hình, và việc lưu ở màn TEM còn treo từ 1.4.0 có nằm trong lần
  thử này không thì chưa rõ). Các dòng dưới đây là danh sách viết trước lần thử đó.
- Toàn bộ trên PDA: lần đồng bộ đầu (thời gian và bộ nhớ trên CT48 qua Wi-Fi kho; máy ngủ giữa chừng
  thì lần đó hỏng và 1 giờ sau thử lại), header "đồng bộ 35%" / "Circa dd/MM" có vừa 480 px không, khu
  đồng bộ trong Cài đặt, dòng Parent QR trên màn chính và popup.
- Khóa Circa trên PDA có đọc được 2 API trên không (khóa trên máy build có `product.view` +
  `product_rfid.view`); bị 401/403 thì Cài đặt ghi lý do và mỗi giờ thử lại một lần gọi.
- `SyncManager` (lịch, hủy, ghi file) không có unit test — cần `Context`; chỉ `GlobalSync` được test.
- `assets/products.dat` **chưa** được làm mới từ Circa: bản cài mới vẫn bắt đầu bằng bảng 15/11 cho tới
  lần đồng bộ đầu (vài giây sau khi mở app, nếu có mạng + khóa).
- Cursor của danh mục là base64 `{"a":<product_id cuối>}`; app không dựa vào điều đó (chỉ chuyển tiếp).

### 2i. v1.6.0 (versionCode 10, 15/12/2026): danh sách không dán tem + link / QR cập nhật app

Hai yêu cầu của người dùng ngày 15/12/2026. Bản web tương ứng là `web 0.2.0` (`docs/WEB.md`).

**1. Danh sách sản phẩm không dán tem RFID.** Kho có một nhóm sản phẩm không dán tem (kẹo, quà tặng,
phiếu quà, bông gạc...). Cấu hình tem của Circa chỉ có `temthuong` / `temgap` / rỗng, không có giá trị
"không dán": đọc thật ngày 15/12/2026, trong 55 sản phẩm của danh sách Circa Global đang ghi 41 tem
thường, 11 tem gập, 3 chưa cấu hình. Nên danh sách phải nằm ở phía app.

- **Một file cho cả hai app:** `web/data/no-rfid.json`, dạng
  `{"rev":1,"updated":"2026-12-15","count":55,"ids":[5984,10729,...]}`. Chỉ có product ID (repo public,
  không đưa tên). `rev` tăng mỗi lần đổi; `count` phải bằng số phần tử, ID không trùng, số nguyên viết
  không có phần thập phân: file tải dở hay trang lỗi HTML bị loại, app giữ bản tốt đang có.
- **Nguồn:** Google Sheet "Report tiến độ kiểm kê" của người dùng, tab `List sku không dán RFID` (cột
  `product_id`, `product_name`). Sheet đổi thì chạy `node tools/no_rfid_update.mjs <file | ->` (dán cột
  ID, có hay không có dòng tiêu đề đều được): tool kiểm số, bỏ trùng, tăng `rev`, ghi ngày, in ID thêm /
  bớt. `--check` chỉ kiểm file. Sau đó **commit + push**: bản web và các PDA nhận qua GitHub Pages
  (`https://kai-d13.github.io/PDA_RFID/data/no-rfid.json`, workflow `pages.yml` đưa cả `web/` lên).
- **Tự đồng bộ từ sheet (người dùng chọn 15/12/2026, thay cho việc nhờ cập nhật tay):** workflow
  `.github/workflows/no-rfid-sync.yml` chạy mỗi giờ (phút 23) và chạy tay được. Nó gọi
  `tools/no_rfid_sync.mjs`: đổi link sheet thành địa chỉ xuất CSV của đúng tab (link **phải có số tab
  `gid=...`**, thiếu thì từ chối vì sẽ đọc nhầm tab đầu; nhận cả dạng `/spreadsheets/u/0/d/...`), đọc cột
  `product_id` ở dòng đầu (CSV theo RFC 4180, tên sản phẩm có dấu phẩy / xuống dòng không làm lệch), so
  với file. Lỗi mạng, HTTP 429 / 5xx thì thử lại (3 lần, cách 10 giây) trước khi báo lỗi. Khác thì ghi
  file (`rev` + 1, ngày theo giờ Việt Nam), chạy `--check` và toàn bộ test web, **bot commit đúng một
  file** (`github-actions[bot]`, "Danh sách không dán tem: rev N, x SP (thêm a, bớt b), đồng bộ từ
  sheet") rồi tự gọi `pages.yml` (push do workflow tạo ra không kích hoạt workflow khác, nên phải gọi
  bằng `gh workflow run`; cũng vì vậy "Build APK" không chạy cho commit của bot).
  - **Link sheet là secret `NO_RFID_SHEET_URL`** của repo (Settings → Secrets and variables → Actions).
    Sheet phải để "ai có link cũng xem được", và link mở được **cả file báo cáo**, nên không ghi vào
    repo, tài liệu hay log. Script chỉ in product ID và số dòng, không in link, tên sản phẩm hay nội
    dung ô (log của workflow trong repo công khai ai cũng đọc được). Chưa có secret thì tác vụ chỉ cảnh
    báo rồi thôi. `web/test/sync.test.mjs` kiểm không file nào trong repo chứa địa chỉ spreadsheet.
  - **Dừng, không đổi gì (job đỏ, GitHub gửi email cho người sửa lịch chạy gần nhất):** không đọc được
    sheet dưới dạng CSV (ví dụ sheet bị tắt chia sẻ), không có cột `product_id`, sheet không còn ID
    nào, một dòng có ô ID không phải product ID (kể cả số có dấu phẩy ngăn nghìn, `#N/A`), một dòng ô ID
    trống mà cột khác có chữ (tên thiếu ID, ghi chú bên lề, dòng tổng: **tab này chỉ nên có bảng danh
    sách**), dòng tiêu đề không nằm ở dòng 1, hoặc thay đổi trông như nhầm: một lần bớt hơn 1/5 danh sách (luôn cho bớt tới 5) hay thêm hơn 100
    sản phẩm. Trường hợp cuối, nếu sheet đúng thì chạy tay workflow với ô **force**.
  - **Không ai duyệt:** một ID hợp lệ gõ nhầm vào sheet sẽ thành KHÔNG DÁN TEM trên bản web trong khoảng
    một giờ và trên PDA trong vòng 24 giờ. Người dùng đã được báo điều này trước khi chọn. Xóa nhầm vài
    dòng (tới 1/5 danh sách) cũng được áp dụng luôn, sản phẩm đó quay về loại tem của Circa. Sửa lại sheet
    là sửa được (vòng sau bot cập nhật, `rev` tăng).
  - **Trang không lên sau khi bot commit:** mỗi vòng không có thay đổi, workflow so file trên Pages với
    file trong repo; khác nhau thì gọi lại `pages.yml`. Nhờ vậy một lần `pages.yml` lỗi không làm trang
    kẹt ở danh sách cũ.
  - **Chưa kiểm:** Google có bỏ các dòng đang bị ẩn / lọc khỏi bản xuất CSV không (nếu có, ẩn dòng sẽ
    thành gỡ sản phẩm khỏi danh sách); Google có giới hạn tần suất với máy chạy của GitHub không.
  - **Lưu ý vận hành:** GitHub tự tắt workflow theo lịch nếu repo 60 ngày không có hoạt động (có email
    báo trước; bật lại ở trang Actions). Lịch `schedule` của GitHub có thể trễ vài chục phút. Bot commit
    thẳng lên `main`: **`git pull` trước khi làm việc**, và đừng sửa tay file danh sách.
- **Quy tắc (giống nhau ở hai app):** sản phẩm có trong danh sách thì **danh sách thắng** mọi nguồn
  (Circa Client / Global, bảng local, API Buymed vốn mặc định trả tem gập), và không gọi cấu hình tem
  Circa cho sản phẩm đó. Trạng thái `LookupResult.NO_TAG = 9` (số 8 là `TAG_UNKNOWN` của bản web). Thẻ
  **KHÔNG DÁN TEM**, màu tím `#6A1B9A`, dòng phụ "Sản phẩm này không dán tem RFID"; chip lịch sử "KHÔNG
  DÁN"; 3 tiếng bíp ngắn + rung; bộ đếm thêm mục "Không dán". Popup: "Loại tem: Không dán tem", nguồn
  "Danh sách không dán tem · cập nhật dd/MM/yyyy". Tồn POS, Tồn NW, Parent QR, lịch sử tồn kho như cũ.
  LÀM MỚI không ghi đè trạng thái này (`MainActivity.loadExtra` bỏ qua `applyTag`). Màn TEM mở sản phẩm
  thuộc danh sách thì hiện một dòng nhắc, vẫn lưu được.
- **PDA:** `NoTagList` (đọc file, logic thuần), `NoTagStore` (bản đóng gói trong APK + bản tải về ở
  `filesDir/no-rfid.json`, dùng bản `rev` lớn hơn; tải lại mỗi 24 giờ, lỗi thì 1 giờ sau thử lại; ghi
  file tạm rồi đổi tên), `PublicFile` (GET https không kèm khóa nào, và quy tắc lịch 24 giờ / 1 giờ).
  Màn quét hỏi lịch mỗi 10 phút trong `syncTick` (cùng chỗ với đồng bộ Global). Chỉ cần bật "tra cứu
  online" và có mạng, **không cần khóa API**. Cài đặt có mục "DANH SÁCH KHÔNG DÁN TEM" (số SP, ngày, lần
  tải cuối, nút tải lại).
- **Đóng gói:** `web/data` là thư mục asset thứ hai ở cả ba đường build (`-A web/data` trong
  `tools/build_win.sh` và `build_apk.sh`; `sourceSets.main.assets.srcDirs` trong `app/build.gradle`),
  không chép file. APK mới cài đã có danh sách của ngày build; trước khi push thì PDA dùng bản này.
- **Test:** `NoTagTest` đọc **cùng bộ ca** với bản web (`web/test/fixtures/notag-cases.json`, 38 ca) và
  đọc chính `web/data/no-rfid.json`. Bộ đọc Java dùng `org.json` (dễ dãi hơn `JSON.parse` với cú pháp
  lạ như nháy đơn); đã chặn thêm "phải bắt đầu bằng `{` và kết thúc bằng `}`".

**2. Cập nhật app bằng link / mã QR.** Từ 1.2.0 APK chỉ chép qua USB. Giờ có một trang tải cố định, in
thành mã QR; PDA quét, tải, cài đè.

- **Trên Cloud Storage** (bucket và thư mục chỉ ghi ở `.build-cache/update/`, không đưa vào repo): một
  thư mục `public-docs/rfid-tem-check-<12 hex>/` gồm `index.html` (trang tải, no-cache), `version.json`
  (no-cache) và `rfid-tem-check-<versionName>-<versionCode>.apk`. **Mã QR trỏ vào `index.html`**, không
  đổi qua các bản.
- **Script:** `tools/publish_apk.mjs` (Node, không cần gcloud; mẫu trang `tools/update_page.html`).
  `prepare --bucket <tên> [--key-from <file>]` chạy một lần trên máy build: tạo tên thư mục, chép khóa
  service account vào `.build-cache/gcs/key.json`, ghi `UPDATE_URL` vào `BuiltinKeys.java` (gitignored).
  `check [apk]`: mọi bước kiểm + bản xem trước của trang ở `.build-cache/update/preview/`, không tải
  lên. `publish [apk]`: kiểm gói (`aapt2`), chứng thư ký (`tools/ApkCert.java`, phải đúng khóa release),
  APK có đúng `UPDATE_URL` của thư mục; không cho hạ phiên bản; tải APK lên (tên đã có thì không ghi
  đè), tải lại và so SHA-256, rồi mới ghi `index.html` và cuối cùng `version.json`; đọc lại cả ba; tạo
  `link.txt`, `update-qr.png` (`tools/QrPng.java`) và `update-qr.html` (tờ in) trong
  `.build-cache/update/`. "Bản này có gì mới" lấy từ mục `## <versionName>` của `CHANGELOG.md` ở gốc
  repo (thiếu mục thì script dừng). Script không in link, tên bucket hay khóa ra màn hình.
- **App tự báo bản mới:** `UpdateChecker` + `UpdateInfo`. Địa chỉ `version.json` lấy bằng reflection từ
  `BuiltinKeys.UPDATE_URL` (`Settings.BUILTIN_UPDATE_URL`); build không có (CI, clone mới) thì không
  kiểm tra, mục trong Cài đặt ghi rõ. Mỗi 24 giờ (cùng `syncTick`) đọc `version.json`; `versionCode` lớn
  hơn bản đang cài thì màn quét hiện thanh vàng **"Có bản mới x.y.z · bấm để cập nhật"**, bấm mở trang
  tải bằng trình duyệt (`ACTION_VIEW`). App **không** tự tải hay cài, nên không thêm quyền nào. Quét
  chính mã QR của trang tải trong app (từ 1.6.0) cũng mở trang đó (`MainActivity.handleScan`). Cài đặt
  có mục "PHIÊN BẢN APP" với nút "Kiểm tra bản mới" và "Mở trang tải".
- **Khóa Nextwaves trong APK và nơi đăng: ĐỌC TRƯỚC KHI ĐĂNG.** APK build trên máy có
  `BuiltinKeys.NW_KEY` chứa khóa Nextwaves. Người dùng đã chọn (15/12/2026) đăng APK có khóa ở một link
  khó đoán. Khi làm mới thấy: **bucket cho phép liệt kê công khai** (ai biết tên bucket đều xem được
  danh sách thư mục, không cần đăng nhập), nên tên thư mục khó đoán **không** giấu được file. Vì vậy
  `publish` từ chối APK có khóa trừ khi thêm `--with-key`, và chỉ dùng cờ đó khi người dùng đã đồng ý
  sau khi biết điều này. **Đã đăng 1.6.0 (10) ngày 15/12/2026 với `--with-key`:** người dùng được báo
  ba hướng (APK không khóa / APK có khóa / nơi khác không liệt kê được) và chọn "APK có khóa". Sự đồng ý
  đó chỉ cho lần đăng này: **mỗi bản sau phải hỏi lại** trước khi dùng `--with-key`. Hệ quả cần nhớ:
  khóa Nextwaves coi như người ngoài có thể lấy được; nếu sau này đổi khóa thì build lại và đăng bản mới.
  Phương án không lộ khóa (chưa dùng): đăng APK không có khóa (build với `NW_KEY` rỗng), mỗi PDA quét
  một lần mã QR cài đặt có khóa Nextwaves (khóa lưu trong Cài đặt, cập nhật app không mất).
- **Kiểm sau khi đăng (15/12/2026, không đăng nhập, từ máy build):** trang tải, `version.json` và APK
  đều trả 200 với đúng content-type và cache (`no-cache` cho hai file đầu); APK tải về có SHA-256 trùng
  bản build và trùng `version.json`; ảnh QR giải mã ra đúng link trang tải; chạy chính `PublicFile.get` +
  `UpdateInfo.parse` của app với `UPDATE_URL` trong bản build: đọc được 1.6.0 (10), không báo bản mới
  trên 1.6.0, có báo nếu máy đang ở versionCode 9. Chưa kiểm: PDA thật quét mã, tải và cài đè.
- **In mã QR:** mở `.build-cache/update/update-qr.html` trên máy build rồi in (ảnh là
  `update-qr.png` cùng thư mục). Mã trỏ vào trang tải nên dùng mãi, không phải in lại khi có bản mới.

**Đã chạy thật (15/12/2026, máy build Windows, không có PDA):** `tools/build_win.sh`: 83 test JUnit đạt
(thêm `NoTagTest` 11, `UpdateTest` 6), không có `invokedynamic`, APK 1.6.0 (10) ký đúng khóa release,
trong APK có `assets/no-rfid.json` giống hệt `web/data/no-rfid.json`. `node --test web/test/*.test.mjs`
đạt. So 55 ID với sheet: khớp. `publish_apk.mjs check` đạt; khóa service account xin được token và
`testPermissions` trả đủ `create / delete / get` (chỉ hỏi quyền, chưa ghi gì lên bucket).

**Review độc lập (một phiên không viết code này, 15/12/2026):** 1 lỗi thật ở bản web (popup của sản phẩm
không dán tem vẫn hiện dòng "Đơn vị dán tem: Circa: ..."; bài test cũ không bắt được), 1 lỗ hổng test ở PDA
(quy tắc "danh sách thắng" chưa có bài nào: đã tách `Resolver.markIfListed` và đưa việc chặn vào
`Resolver.applyTag` để test được), và các lỗi nhỏ: `prepare --key-from` treo với file bắt đầu bằng `{`,
`publish` bỏ qua đối số gõ sai, kiểm content-type của APK sau khi đã ghi trang, tiếng bíp còn sót đè lên
kết quả kế tiếp, cờ `running` không nằm trong `finally`. Đã sửa hết kèm test. Ghi nhận, không đổi: PDA giữ
bản đóng gói khi `rev` trên trang lùi lại còn bản web thì theo trang, nên **không revert file danh sách**,
muốn bỏ thay đổi thì chạy lại `tools/no_rfid_update.mjs` (rev tăng). Chưa chạy: `build_apk.sh` (Linux, `aapt`
cũ với hai `-A`). Gradle với thư mục asset thứ hai: **đã chạy trên CI khi push `26570e7` (15/12/2026), đạt**
(run "Build APK" `49488576823`); cùng lúc "Web app (GitHub Pages)" đạt, trang lên `web 0.2.0` và
`data/no-rfid.json` trên Pages trùng từng byte với file trong repo.

**Chưa kiểm được trên máy build:** mọi thứ trên PDA thật: màu tím và chữ KHÔNG DÁN TEM trên màn 480 px,
3 tiếng bíp (`ToneGenerator.TONE_DTMF_1` ba lần, cách nhau 180 ms) có nghe khác tem gập không, bộ đếm 4
mục có xuống dòng gọn không, mục mới trong Cài đặt, lần tải danh sách đầu tiên qua Wi-Fi kho, trình
duyệt của PDA có tải và mở được APK không (CT48 có thể hỏi quyền "cài ứng dụng không rõ nguồn"), thanh
"Có bản mới" (chỉ hiện khi có bản sau 1.6.0), quét mã QR trang tải trong app. `NoTagStore`,
`UpdateChecker` và nhánh mới trong `Resolver.resolve` cần `Context` nên không có unit test; logic thuần
của chúng (`NoTagList`, `UpdateInfo`, `PublicFile.due`, `Resolver.applyNoTag`) thì có.

### 2j. v1.6.1 (versionCode 11) + web 0.2.2 (23/12/2026): Tồn POS không tính hàng thất lạc

Người dùng yêu cầu kiểm tra cách tính Tồn POS khi sản phẩm / SKU có hàng "missing", rồi chọn hướng sửa
dưới đây.

**Lỗi:** `on_hand_qty` cấp SKU của `stock/search` gồm cả hàng ở vị trí `WH-MISSING` ("Kho thất lạc"), app
lấy nguyên số đó làm Tồn POS. Ví dụ BEVERLY ngày 23/12/2026: SP 879872 hiện "Tồn POS: 40 miếng" trong
khi cả 40 đều đã thất lạc; SP 2271 hiện 125 viên, thật còn 100. Cả bốn kho đã đọc đều có SKU dính, có SKU
chỉ còn hàng thất lạc (`docs/API.md`, mục "Điểm bất thường"; số liệu từng kho không ghi vào repo công khai).

**Quy tắc mới (PDA `CircaClient`, web `circa.js`, hai bên giống nhau):**

- `parseStock`: vị trí có `location_code` = `WH-MISSING` (`MISSING_LOCATION`, không phân biệt hoa thường)
  được đánh dấu `Location.missing`; `SkuStock.onHand` và `Stock.onHand` = `on_hand_qty` trừ hàng thất lạc;
  số thất lạc giữ ở `SkuStock.missing` / `Stock.missing`. Mọi chỗ dùng `Stock.onHand` (dòng Tồn POS, quy
  đổi "= 3 hộp", dòng lịch sử quét, tồn cuối kỳ của lịch sử) tự theo số mới.
- Dòng Tồn POS trên màn quét thêm "· thất lạc 25 viên" (`missingNote`); popup chi tiết thêm "· thất lạc
  25 viên (không tính vào tồn)" và vẫn liệt kê vị trí "Kho thất lạc (WH-MISSING)" cùng các lô của nó để
  truy được. Dòng "có thể bán" chỉ còn hiện khi khác Tồn POS mới (tức là khi có hàng ở Kho Inbound).
- `lotRows` ("Theo lô") bỏ lô ở vị trí thất lạc.
- `parseHistory`: dòng ở `location.code` = `WH-MISSING` được đánh dấu `Move.missing`; `historyView` bỏ các
  dòng đó (không liệt kê, không tính nhập / xuất). Tồn đầu kỳ = tồn hiện tại (đã trừ thất lạc) − các dòng
  còn lại, nên đẳng thức đầu kỳ + nhập − xuất = cuối kỳ vẫn đúng. Dòng điều chỉnh ở kệ
  (`CHANGE_QUANTITY_*`) có dòng đối ứng ở kho thất lạc (cùng `ref_number`, SKU, `lot_date`, ngược chiều)
  mang `Move.lost` và hiện "Chuyển sang thất lạc" / "Tìm lại từ thất lạc" (`moveTitle`). Các dòng
  `CHANGE_QUANTITY_*` khác hiện "Điều chỉnh tăng" / "Điều chỉnh giảm".

**Đã kiểm:** 86 test JUnit đạt (3 bài mới trong `StockHistoryTest`), 587 test web đạt (6 bài mới trong
`circa.test.mjs`, `view.test.mjs`), build `dist/rfid-tem-check-1.6.1.apk` bằng `tools/build_win.sh` (ký khóa
release). Code web đã sửa chạy trên phản hồi thật của Circa (BEVERLY, 23/12/2026): 879872 → "Tồn POS: 0
miếng · thất lạc 40 miếng", lịch sử 30 ngày một dòng "Chuyển sang thất lạc −40", đầu kỳ 40, cuối kỳ 0;
2271 → "100 viên · thất lạc 25 viên", Theo lô chỉ còn lô ở General; 1885 (không có hàng thất lạc) không đổi.

**Đăng (23/12/2026):** người dùng xác nhận commit + push và đăng APK 1.6.1 có khóa Nextwaves cho lần
này (hỏi riêng, theo mục 2i). `publish_apk.mjs publish --with-key`: đạt. Kiểm sau khi đăng, không đăng
nhập: `version.json` trả 1.6.1 (11), `no-cache`; trang tải có 1.6.1 và trỏ đúng file APK; APK tải về trùng
SHA-256 với bản build và với `version.json`. Mã QR trang tải không đổi. APK build sau khi kéo danh sách
không dán tem rev 8.

**Chưa kiểm:** code Java trên phản hồi thật (chỉ qua unit test dùng phản hồi dựng theo mẫu thật); hiển thị
trên PDA và điện thoại; ca "tìm lại từ thất lạc" thật; SKU có số âm ở kho thất lạc; `systemStock` của
Nextwaves có gồm hàng thất lạc không (Tồn NW không qua logic này); 29 kho chưa quét.

## 3. Vấn đề cốt lõi: QR không chứa product_id

`1787548411337B731` = `1787548411337` (epoch ms lúc sinh mã, 13 chữ số) + `B7` (machineCode) +
`31` (số thứ tự). Không có product_id → không thể "parse QR rồi tra local" cho mã chưa gặp.

Luồng tra trong `Resolver.resolve()`, cách rẻ chạy trước:

1. **product_id trong nội dung quét** → tra local. Nhận: số 1–10 chữ số (gõ tay), tham số
   `p=`, `pid=`, `productId=`, `product_id=` trong URL, hoặc JSON `{"productId": …}`.
2. **Cache mã QR** (SQLite `qr_cache`): mã đã từng tra API → product_id → tra local.
3. **Suy ra theo lô in** (SQLite `batch_cache`, **mặc định TẮT**): khóa = 13 số đầu + machineCode
   (lấy từ response API). Giả định: mã sinh trong cùng một lần gọi generate thuộc cùng một sản phẩm.
   Chỉ dựa trên ví dụ trong tài liệu API — **chưa được đội QR xác nhận**. Nếu một khóa khớp nhiều
   product khác nhau thì bỏ qua (coi như không biết).
4. **Circa POS** `GET /v1/pos/{store}/qr/{code}` (từ v1.1.0; cần bật online, có khóa Circa và đã
   chọn kho) → product_id, SKU, lô, HSD, đơn vị trên QR, ảnh → lưu `qr_cache` (cột `sku, lot, expiry,
   unit`, DB version 2, nâng cấp bằng `ALTER TABLE` nên cache cũ trên máy được giữ). Circa không trả
   machineCode nên đường này không nạp `batch_cache`.
5. **API check Buymed** (dự phòng: khi Circa không tra được/không cấu hình, có token) → lưu
   `qr_cache` + `batch_cache`.

Hiển thị:
- Đường 1–4: loại tem lấy từ **dữ liệu local** (Circa không trả loại tem). Không có trong local →
  `KHÔNG CÓ DỮ LIỆU`, tên lấy từ Circa.
- Đường 5: hiển thị `rfidTagType` **của API Buymed** (vì cấu hình theo từng customer), và cảnh báo nếu
  local khác hoặc local không có sản phẩm. Lý do: API là nguồn đúng tại thời điểm đó; cảnh báo giúp
  phát hiện file dữ liệu cũ.

Tồn kho + chi tiết sản phẩm (`Resolver.fetchExtra`) chạy **sau** khi đã hiện loại tem, trên executor
riêng (`MainActivity.net`), nên API chậm không làm chậm việc quét. Tồn kho cache 60 s theo
(kho, product) — quét liên tiếp nhiều thùng cùng sản phẩm chỉ hỏi một lần; nút LÀM MỚI trong popup bỏ
qua cache. Chi tiết sản phẩm (ảnh, quy cách, quy đổi đơn vị) cache theo product trong phiên; Circa trả
lỗi (vd. 404) thì 10 phút sau mới hỏi lại; mất mạng ở bước tồn kho thì bỏ qua bước chi tiết.

Hướng triệt để (đã đề xuất cho người dùng, chưa ai làm):
- **In `?p=<productId>` vào QR** khi sinh mã. Tài liệu API nói query string bị bỏ qua, nên API cũ vẫn
  chạy; app đã hỗ trợ sẵn `p=` → 100% offline.
- Hoặc endpoint nhẹ `code → productId` không gọi sang Circa.
- Hoặc xuất định kỳ bảng `mã QR → productId` theo PO đang nhập để nạp vào máy.

## 4. Dữ liệu

- Nguồn hiện tại (từ v1.1.0): `loai_tem_rfid_global_san_pham.xlsx` (người dùng gửi 15/11/2026; **không
  có trong repo**), sheet `global_rfid_tag_type`, cột `product_id, product_name, volumes, type_tag,
  type_tag_label, rfid_unit_name, configured`. Ô kiểu `t="str"`, không có `sharedStrings.xml`.
  72.394 SP: `temthuong` 42.709 · `temgap` 21.151 · chưa cấu hình 8.534. Cột `volumes` (quy cách)
  chưa đưa vào app (popup lấy quy cách từ Circa).
- File `Master data rfid 1.xlsx` (13/11) **không có loại tem** (chỉ đơn vị in + tỷ lệ quy đổi) —
  không dùng được thay thế.
- Nguồn cũ (v1.0.x): `rfid_client_san_pham_1.xlsx` (05/11/2026), sheet `client_rfid_unit`, cột:
  `product_id, product_name, type_tag, type_tag_label, rfid_unit_name`; chuỗi inline.
- 72.225 sản phẩm (dữ liệu cũ), không trùng ID, ID lớn nhất 999903777:
  `temthuong` 42.721 · `temgap` 18.888 · chưa cấu hình (`type_tag` rỗng, nhãn "Chưa cấu hình") 10.616.
- `rfid_unit_name` phổ biến: hộp 43.113, (trống) 10.618, chai 8.872, tuýp 2.301, gói 2.178, cái 1.775,
  hũ 789, lốc 467, túi 412, vỉ 333…
- Kiểm tra chéo với API: product 1101363 → local `temthuong`/`hộp`, API cũng `temthuong`/`hộp`.
- Định dạng nội bộ của app: TSV nén gzip, mỗi dòng
  `product_id \t type_tag \t rfid_unit_name \t product_name` (type rỗng = chưa cấu hình).
  - Đóng gói trong APK: `app/src/main/assets/products.dat` (gzip; **phải** đuôi `.dat`, vì aapt tự
    giải nén và bỏ đuôi file `.gz` → app không mở được; `build_apk.sh` dùng `-0 dat`, Gradle dùng
    `noCompress 'dat'`).
  - Dữ liệu nhập trên máy: `filesDir/products.tsv.gz`, ưu tiên hơn asset. "Dữ liệu gốc" trong Cài đặt
    xóa file này.
- Tạo/cập nhật: `tools/xlsx_to_tsv.py` (openpyxl). Nhập trên máy: Cài đặt → Nhập dữ liệu, nhận
  `.xlsx`, `.tsv.gz`, `.csv`/`.tsv` (`,` `;` tab, có hoặc không header), `.json` (mảng object hoặc
  object chứa mảng). Định dạng nhận theo nội dung (magic bytes), không theo tên file. Cột nhận theo tên
  (không phân biệt hoa thường, bỏ ký tự không phải chữ/số), có alias: `productId`, `rfidTagType`,
  `rfidUnit`, `productName`…; thiếu `type_tag` thì suy từ `type_tag_label`.

## 5. Kiến trúc mã

Java thuần, framework Android, không AndroidX. Phụ thuộc duy nhất: `com.google.zxing:core:3.3.3`.
~2.400 dòng.

| File | Vai trò |
|---|---|
| `RfidApp` | Application; giữ singleton `ProductRepository`, `ScanCache`, `Settings`, `Resolver`; nạp dữ liệu nền khi khởi động |
| `MainActivity` | Màn hình quét. Nhận input qua keyboard wedge (Enter/Tab/`\n`), broadcast, camera. Bỏ trùng cùng chuỗi trong 800 ms. Header có dòng **Kho** (chạm → chọn kho), thẻ loại tem có màu, khung sản phẩm (chạm → popup), bộ đếm — ba phần này là header của `ListView` lịch sử (`main_header.xml`, từ v1.1.1) nên cuộn cùng lịch sử; lịch sử 200 dòng gần nhất (chỉ trong RAM, chạm → popup; vị trí trừ `getHeaderViewsCount()`). Mỗi lần quét cuộn về đầu. Mở popup mà Tồn POS hoặc Tồn NW cũ hơn 60 s thì tự lấy lại. Ba executor: `exec` (tra mã), `net` (Tồn POS/chi tiết), `nwNet` (Tồn NW). Từ v1.2.0 hàng quét chỉ có ô nhập + ABC. Lần đầu có khóa mà chưa chọn kho → tự mở `StoreActivity` |
| `StockHistoryDialog` | Popup lịch sử tồn kho 30 ngày (v1.3.0): tóm tắt tồn đầu kỳ / nhập / xuất / tồn hiện tại + `ListView` giao dịch; cùng kiểu cửa sổ không lấy focus phím như `ScanDetailDialog`; `MainActivity.loadHistory` nạp trên executor `histNet` |
| `GlobalSync`, `SyncManager` | Đồng bộ bảng local từ cấu hình tem Global của Circa (v1.5.0, mục 2h): `GlobalSync.run` là logic thuần (danh mục → cấu hình theo lô 500 id, tất cả hoặc không, test được trên JVM); `SyncManager` (singleton trong `RfidApp`) lo lịch 24 giờ, luồng nền, hủy, tiến độ cho màn chính và Cài đặt |
| `TagConfigActivity` | Màn Quản lý tem RFID (v1.4.0, mục 2g): nút TEM ở màn chính hoặc "SỬA CẤU HÌNH TEM ›" trong popup; nhận wedge + broadcast như màn chính; executor riêng `net`; `generation` bỏ câu trả lời về muộn; `saveError` giữ dải đỏ khi lưu lỗi; lưu xong gọi `Resolver.tagChanged` |
| `ScanDetailDialog` | Popup một lần quét: ảnh (chạm để xem ảnh tiếp), tên, quy cách, ID/SKU/QR/lô/HSD/đơn vị, thời điểm + kho lúc quét, cảnh báo (từ v1.2.0 không còn dòng nguồn), Tồn POS, Tồn NW, tồn POS theo SKU → vị trí → lô (tối đa 80 dòng), nút LÀM MỚI (cả POS lẫn NW). Cửa sổ không lấy focus phím (`FLAG_NOT_FOCUSABLE`) nên máy quét wedge vẫn gõ vào màn hình chính; Back do `MainActivity` đóng popup |
| `StoreActivity` | Chọn kho: `CircaClient.stores` (`/v1/authz/me`), tìm không dấu theo tên/mã POS, lưu id/code/name/client_id; đổi kho thì xóa cache tồn |
| `CircaClient` | Circa POS API (mục A của `docs/API.md`): `stores`, `qr`, `stock`, `detail`, `history` (v1.3.0), `tagConfig` / `saveTagConfig` / `searchProducts` (v1.4.0; `tagRequest` gọi `X-Circa-App: pos`, bị 403 thì thử `admin`); tách parse khỏi HTTP để test trên JVM; `Auth` thay cho `Settings` để gọi được trên JVM thường; `stockLine` đổi tồn từ đơn vị gốc sang đơn vị dán tem |
| `NextwavesClient` | Nextwaves public API (mục C của `docs/API.md`): `product` (Circa id → SP NW), `epcStock` (summary + sổ kho lật trang + tra từng EPC khi lệch, ≤ 200 EPC, 4 luồng), retry 429; `warehouseFor` khớp kho Circa → kho NW theo tên; parse tách khỏi HTTP |
| `ImageLoader` | Tải ảnh https (tối đa 8 MB), giảm mẫu rồi thu về ~720 px, `LruCache` ≤ 8 MB và ≤ 1/8 heap, 2 luồng, không cache đĩa |
| `Resolver` | Luồng tra (mục 3) chạy trên executor đơn luồng; `fetchExtra` lấy tồn kho (cache 60 s theo kho + SP) + chi tiết (cache phiên, lỗi thì 10 phút hỏi lại); `fetchNw` đếm thẻ NW (cache 60 s theo kho NW + SP, SP NW cache phiên, 404 hỏi lại sau 10 phút); QR cài đặt và đổi khóa/kho xóa các cache này |
| `QrParser` | Làm sạch input (ký tự điều khiển, BOM, zero-width, tiền tố AIM `]Q1`), phân loại EMPTY / PRODUCT_ID / QR_CODE / CONFIG; tách timestamp/machine |
| `ProductRepository` | `HashMap<Long, Product>` trong RAM (ước tính ~15 MB, chưa đo), `CountDownLatch` báo đã nạp xong; thay dữ liệu bằng ghi file tạm rồi rename |
| `ProductStore` | Đọc/ghi TSV gzip |
| `TableImporter` | CSV/TSV (RFC 4180, field nhiều dòng) và XLSX (ZipFile + XmlPullParser, sharedStrings/inline/rich text, tìm sheet đầu qua workbook rels). Không phụ thuộc Android ngoài interface XmlPullParser → test được trên JVM |
| `DataImporter` | Copy URI vào cache, nhận dạng định dạng, JSON qua `android.util.JsonReader` |
| `ScanCache` | SQLite `scan_cache.db` (version 2): `qr_cache(code PK, product_id, created, sku, lot, expiry, unit)`, `batch_cache(ts, machine, product_id, created, PK(ts,machine))` |
| `ApiClient` | API Buymed (dự phòng): `HttpURLConnection` POST check, timeout kết nối 6 s / đọc 12 s, parse bằng `org.json`; `describeFailure` dùng chung cho cả Circa |
| `Settings` | SharedPreferences `settings`; áp dụng QR cấu hình `RFIDCFG:`; khóa Circa và mã kho chỉ giữ ký tự ASCII in được (`headerSafe`) vì đi vào header HTTP |
| `SettingsActivity` | Form cài đặt; nhập dữ liệu (SAF `ACTION_OPEN_DOCUMENT`), khôi phục dữ liệu gốc, xóa cache; việc nặng chạy nền sau dialog chặn |
| `CameraScanActivity` | Camera1 + ZXing core (QR, DataMatrix, Code128, EAN-13), cắt giữa khung rồi thử lại cả khung, đèn flash, tự xin quyền camera |
| `Feedback` | Âm: thường 1 bíp, gập 2 bíp, lỗi âm dài + rung |
| `LookupResult`, `HistoryAdapter`, `Product`, `DateFmt` | Model/hiển thị |

Màu (từ v1.1.0 theo màn hình mẫu người dùng gửi, "Tem Thường – Vita C glucose"): header `#1F5FA8`,
nút `#1F6FC5`, nền `#F3F5F8`; tem thường `#23843A` xanh lá, tem gập `#D9730D` cam, loại khác/cài đặt
`#1F5FA8`, chưa cấu hình `#5F6B73` xám, lỗi/không có dữ liệu `#B3261E` đỏ. Chữ loại tem 30sp (v1.0: 40sp).

### Cài đặt (SharedPreferences `settings`)

| Khóa | Mặc định | |
|---|---|---|
| `base_url` | `https://open-apis.buymed.com` | |
| `token` | rỗng | thêm `Basic ` nếu không có dấu cách |
| `customer_id` | 32145 | |
| `online` | true | gọi API khi tra offline không ra |
| `batch_inference` | false | mục 3 bước 3 |
| `scan_action`, `scan_extra` | rỗng | broadcast tùy chỉnh |
| `sound`, `vibrate` | true | |
| `circa_key` | rỗng | khóa Circa POS, gửi `Bearer` tới `CircaClient.BASE_URL` (cố định `https://api.v2.circa.vn`) |
| `store_id`, `store_code`, `store_name`, `circa_client_id` | rỗng / 1 | kho đang chọn |
| `nw_key` | rỗng | khóa Nextwaves (v1.2.0), gửi `Bearer` tới `NextwavesClient.BASE_URL` (cố định) |
| `nw_warehouse_id` | rỗng | UUID kho NW nhập tay; từ v1.4.0 chỉ dùng khi kho không tự khớp (mục 2f) |
| `nw_warehouse_found` | rỗng | `storeId`, `warehouseId`, tên (ngăn bằng xuống dòng): kho NW app tự tìm theo tên cho kho Circa đó (v1.4.0) |
| `sync_auto` | true | tự đồng bộ Global mỗi 24 giờ (v1.5.0, mục 2h); lưu ngay khi chạm, không qua nút LƯU |
| `sync_at`, `sync_try_at`, `sync_walk_at` | 0 | lần đồng bộ thành công / lần thử / lần đi hết danh mục gần nhất (ms) |
| `sync_total`, `sync_msg`, `sync_failed` | -1 / rỗng / false | số SP của danh mục ở lần đi gần nhất; tóm tắt hoặc lý do lỗi của lần gần nhất |

`online` từ v1.1.0 điều khiển cả Circa (tra mã + tồn kho) lẫn Buymed, từ v1.2.0 cả Nextwaves.

QR cấu hình: `RFIDCFG:{"circaKey":…,"nwKey":…,"nwWarehouseId":…,"storeId":…,"storeCode":…,"storeName":…,"baseUrl":…,"token":…,"customerId":…,"online":…,"batchInference":…,"scanAction":…,"scanExtra":…}`
(`nwWarehouseId` phải là UUID hoặc rỗng, sai thì cả QR bị từ chối).
An toàn: `baseUrl` phải `https://`; đổi `baseUrl` mà QR không kèm `token` → xóa token đang lưu (để QR
lạ không làm app gửi token sang server khác).

`circaKey` chỉ đổi khóa; địa chỉ Circa cố định trong app nên QR lạ không thể chuyển khóa sang server
khác. `storeId` (kèm `storeCode`/`storeName` tùy chọn) đặt sẵn kho.

Tạo mã: `tools/config_qr.html` — trang HTML một file, chạy offline (thư viện qrcode-generator MIT nhúng
sẵn, không gọi mạng). Nhập khóa Circa (chính), khóa Nextwaves (từ v1.2.0, kiểm dạng
`nwc_pk_…:nwc_sk_…`) và/hoặc token Buymed + môi trường + customerId (mục
"API Buymed (dự phòng)") → QR `RFIDCFG:{circaKey[,baseUrl,token,customerId]}` (tự thêm `Basic ` cho
token Buymed). Ô khóa kiểu password; bấm **Xóa** hoặc đóng tab là xóa khóa và mã QR. Không đưa
`storeId` vào trang: app tự mở màn hình chọn kho sau khi quét.
Đã kiểm (15/11/2026, Node, chạy code của chính trang): payload đúng định dạng `Settings.applyConfig`
(chỉ Circa / Circa + Buymed / chỉ Buymed), chặn khi không nhập gì, khóa có dấu cách, customerId sai
khi có token Buymed; token 162 ký tự vẫn vừa (QR version 11). **Chưa** quét thử bằng PDA, chưa giải mã
ngược QR bằng bộ đọc độc lập.

## 6. Máy quét PDA

- Keyboard wedge: `EditText` tắt bàn phím ảo (`setShowSoftInputOnFocus(false)`), xử lý Enter/Tab qua
  `OnKeyListener` + `OnEditorActionListener`, và ký tự `\n`/`\r` qua `TextWatcher`. Nút `ABC` bật bàn
  phím để gõ tay.
- Broadcast — luôn đăng ký các action sau (`RECEIVER_EXPORTED` từ API 33):
  `com.buymed.rfidtag.SCAN` (của app, dùng cho Zebra DataWedge…), `android.intent.ACTION_DECODE_DATA`
  (Urovo), `com.android.server.scannerservice.broadcast` (iData), `nlscan.action.SCANNER_RESULT`
  (Newland), `scan.rcv.message` (Urovo cũ/Seuic), `com.scanner.broadcast` (**phỏng đoán**),
  `com.honeywell.decode.intent.action.EDIT_DATA` (**phỏng đoán**, Honeywell thường phải tự cấu hình
  action). Extra thử lần lượt: tùy chỉnh, `barcode_string`, `scannerdata`, `SCAN_BARCODE1`, `data`,
  `value`, `barcode`, `com.symbol.datawedge.data_string`, `barcodeData`, `decode_rslt`, `scanResult`,
  `barocode` (byte[]).
- Khi biết model PDA, nên kiểm lại action/extra đúng của hãng và thêm vào `SCAN_ACTIONS`.

## 7. Build

### a) `build_apk.sh` (đã dùng cho v1.0.0)

Linux/WSL, không cần Android SDK. Gói apt: `openjdk-17-jdk aapt zipalign dalvik-exchange apksigner`
(aapt bản Android 14, dx 1.16). `android.jar` API 34 lấy từ `$ANDROID_JAR`, `$ANDROID_HOME`, hoặc tải
từ `raw.githubusercontent.com/Sable/android-platforms`; zxing tải từ Maven Central. Cache ở
`.build-cache/`. Các bước: chèn `package=` vào manifest (aapt1 cần) → `aapt package` (`-0 dat`) →
`javac -source 8 -target 8 -bootclasspath android.jar` → `dalvik-exchange --dex --min-sdk-version=21` →
`aapt add classes.dex` → `zipalign -p 4` → `apksigner` (v1+v2). Nếu thiếu keystore, script **tự tạo
khóa mới** — APK đó sẽ không cài đè được bản cũ.

Hệ quả của toolchain này: **không dùng lambda, method reference, stream**, chỉ Java 8 cú pháp cũ;
không AndroidX/AAR (aapt1 không merge được resource/manifest của AAR).

### b) Gradle / Android Studio (đã chạy trên CI, chưa thử trên Windows)

AGP 8.7.3, Gradle wrapper 8.14.3 (có `distributionSha256Sum`), compileSdk/targetSdk 34, minSdk 21,
Java 1.8. Cần JDK 17+ và Android SDK 34. Ký release bằng `signing/rfidtag-release.jks` nếu có, không
có thì dùng khóa debug.

Lưu ý: khi mở repo trong VS Code ngày 08/11/2026, extension Java/Gradle đã tự chạy Gradle và
**tự nâng wrapper lên 9.7.1** (sửa `gradlew`, `gradlew.bat`, `gradle-wrapper.jar`,
`gradle-wrapper.properties`). Thay đổi đó đã được hoàn tác; nếu thấy lại thì không commit.
Trên Windows: cài Android Studio → mở `C:\tags_RFID` → để Studio tạo `local.properties`/tải SDK →
Build → Generate Signed/Build APK, hoặc `.\gradlew.bat assembleRelease`. Việc đầu tiên nên làm là
chạy thử và sửa lỗi build nếu có.

### c) Ghi chú môi trường cloud cũ (chỉ khi agent chạy trên container Claude Code cloud)

`dl.google.com` bị chặn (`maven.google.com` redirect về đó) → không tải được AGP/SDK. Maven Central
đôi khi trả 429, đợi vài giây thử lại, hoặc dùng `repo1.maven.org` thay `repo.maven.apache.org`.
`raw.githubusercontent.com` dùng được. Host API Buymed bị chặn.

### d) GitHub Actions — `.github/workflows/build.yml`

Chạy khi push vào `main`, khi có PR, hoặc bấm tay (*Run workflow*). `ubuntu-latest` (hiện là
ubuntu-26.04, có sẵn Android SDK) + Temurin JDK 17, cache Gradle. Các bước: khôi phục khóa ký từ
secret (nếu có) → `./gradlew --no-daemon test assembleRelease` (in từng test ra log) → đổi tên APK
thành `rfid-tem-check-<versionName>-<sha7>-<release|debug>.apk`, ghi `SHA256SUMS.txt` và
`aapt dump badging` vào Summary → `apksigner verify --print-certs` (bản `release` mà chứng chỉ
khác SHA-256 `2441b374…5fad3` của khóa RFID Tem Check thì **fail**, không upload) → upload artifact
(giữ 30 ngày); test lỗi thì upload `app/build/reports/tests/` → xóa file khóa.

Khóa release: PKCS12 (dù đuôi `.jks`), alias `rfidtag`, `CN=RFID Tem Check, O=Buymed, C=VN`, hạn đến
2054-03-23, chứng chỉ SHA-256 `2441b37448f4140b586aa1d310040706c08a257882416c87c0083da85fc5fad3`
(trùng chứng chỉ trong `dist/rfid-tem-check-1.0.0.apk`, đã đối chiếu ngày 08/11/2026).

- Secret `RELEASE_KEYSTORE_BASE64` (base64 của `signing/rfidtag-release.jks`) **đã thêm ngày
  08/11/2026** → push vào `main` ra bản `-release`. `RELEASE_KEYSTORE_PASSWORD` (map vào `KS_PASS`
  mà `app/build.gradle` đọc) không cần vì mật khẩu là mặc định. Thiếu secret thì CI ký bằng khóa
  debug sinh mới mỗi lần chạy (đuôi `-debug`), các bản đó không cài đè lên nhau được.
- Secret không có ở PR từ fork → PR luôn ra bản `debug`. `permissions: contents: read`.
- Không đưa token API vào workflow; test file Excel thật (`-Prfid.xlsx`) không chạy trên CI vì file
  không có trong repo.

### e) Windows không có Android Studio (đã dùng cho v1.1.0, 15/11/2026)

Máy người dùng (Windows 11, Git Bash) không có JDK/SDK/WSL/Python. Đã dựng trong `.build-cache/`
(gitignored): Temurin JDK 17 portable (`jdk17-tmp/jdk-17.0.21+9`), `android-34.jar`, jar test, Python
3.12.8 embeddable + openpyxl 3.1.5 (`py/`, cho `tools/xlsx_to_tsv.py`), và từ
Google Maven: `aapt2` 8.7.3-12006047 (windows), `r8` 8.7.18 (d8), `apksig` 8.7.3. Các bước tương đương
`build_apk.sh`: chèn `package=` vào bản sao manifest → `aapt2 compile --dir res` → `aapt2 link -I
android-34.jar --min-sdk-version 21 --target-sdk-version 34 --version-code/--version-name -A assets -0 dat
--java gen` → `javac -source 8 -target 8 -bootclasspath android-34.jar` → `jar` → `D8 --release
--min-api 21 --lib android-34.jar` (cùng zxing) → gộp `classes.dex` vào APK (giữ nguyên kiểu nén) →
ký v1+v2 bằng `com.android.apksig.ApkSigner` với `signing/rfidtag-release.jks` (apksig tự căn lề 4
byte) → `ApkVerifier` + so SHA-256 chứng chỉ + kiểm lề → `aapt2 dump badging`. Script và tool ký
từ v1.3.0 nằm trong repo: `tools/build_win.sh` và `tools/ApkSign.java`.
Kiểm tra compile nhanh không cần aapt2: sinh `R.java` giả từ `res/`, `javac` toàn bộ, quét
`javap -c` tìm `invokedynamic`.

## 8. Test

`app/src/test/java/com/buymed/rfidtag/LogicTest.java` — 21 test JUnit4: các dạng QR trong tài liệu,
làm sạch input, product id trực tiếp/`p=`, QR cấu hình, tách lô, round-trip TSV, CSV có ngoặc kép/alias/
trùng/ID lỗi, CSV `;` và TSV không header, chỉ số cột Excel, parse response API Buymed OK/INVALID, lỗi
mạng; **Circa** (v1.1.0): danh sách kho (sắp theo tên), tra QR, tồn kho (bỏ dòng của sản phẩm khác),
chi tiết + đổi đơn vị ("3.312 viên = 3 hộp", "≈ 1,5 hộp", "30 viên (< 0,1 hộp)"), định dạng số, thông
báo lỗi 401/500/HTML, lỗi mạng ghi đúng tên dịch vụ ("Circa không phản hồi kịp"), làm sạch khóa Circa
(`headerSafe`) và giá trị null trong QR cài đặt (`jsonStr`), URL tồn kho dùng `product_ids`, tìm kho
không dấu; và đọc file Excel thật (chỉ chạy khi có
`-Prfid.xlsx=…`, kiểm cả XmlPullParser bật và tắt namespace, và so từng SP với `assets/products.dat`
khi chạy từ thư mục `app/` hoặc gốc repo).

Smoke test API thật (không commit, cần khóa trong biến môi trường): gọi `CircaClient.stores/qr/stock/
detail` trên JVM với `Auth` dựng tay — đã chạy 15/11/2026: 33 kho; QR `1764138802830C35` → 1467
(116 ms); QR `1792815001086C1` (mã PDA quét hôm 08/11) → 86445; tồn 1467 "3.312 viên = 3 hộp" (Kho
Inbound, 3 lô); mã giả → 500 + thông báo; khóa sai → 401 + thông báo. Chạy lại sau đợt review (cùng
ngày): kết quả như trên, thêm khóa có ký tự xuống dòng → `BAD_REQUEST` + "Khóa API Circa hoặc mã kho
có ký tự không hợp lệ…" (không crash).

Chạy tay không cần Gradle (đã dùng):

```bash
C=.build-cache  # cần: junit-4.13.2, hamcrest-core-1.3, kxml2-2.3.0, json-20240303, android-34.jar
CP="$C/junit-4.13.2.jar:$C/hamcrest-core-1.3.jar:$C/kxml2-2.3.0.jar:$C/json-20240303.jar"
mkdir -p build/test
javac -encoding UTF-8 -d build/test -cp "$CP:$C/android-34.jar" \
  app/src/main/java/com/buymed/rfidtag/{Product,QrParser,ProductStore,TableImporter,ApiClient,Settings}.java \
  app/src/test/java/com/buymed/rfidtag/LogicTest.java
java -Drfid.xlsx=/path/file.xlsx -cp "build/test:$CP" org.junit.runner.JUnitCore com.buymed.rfidtag.LogicTest
```

`NextwavesTest.java` (v1.2.0) — 7 test: khớp kho theo tên, nhãn kho, UUID; parse sản phẩm (có/không
bọc `data`), summary; thuật toán sổ kho (chia đều, xuất, bán lẻ một phần, kho khác bị bỏ, EPC dạng
object, lật trang, trang rỗng, mảng trần, làm tròn 3 số); trả lời từng EPC; dòng hiển thị; lỗi HTTP.

Smoke test NW thật (không commit, khóa đọc từ file ngoài repo, không in khóa): gọi
`NextwavesClient.product/epcStock` cho các SP trong bảng test của brief. 17/11/2026 mới chạy với khóa
giả (401 đúng thông báo); **chưa chạy với khóa thật**.

`NoTagTest.java` và `UpdateTest.java` (v1.6.0, mục 2i) — danh sách không dán tem (cùng bộ ca với bản
web), lịch 24 giờ, đọc `version.json`, nhận ra mã QR trang tải, `UPDATE_URL` tùy chọn.

Chưa có test cho: `Resolver` (phụ thuộc `ScanCache`/`Settings` của Android), `DataImporter.readJson`,
`ImageLoader`, toàn bộ UI (popup, chọn kho, quét khi popup đang mở).

## 9. Quyết định thiết kế và lý do

| Quyết định | Lý do |
|---|---|
| Java thuần, không AndroidX, không lambda | Build được bằng toolchain apt khi không có SDK; APK nhỏ; chạy trên PDA Android 5+ |
| minSdk 21, targetSdk 34 | PDA đời cũ; Android 14 chặn cài app targetSdk < 23 |
| Camera1 + ZXing core thay vì zxing-android-embedded/ML Kit | Không cần AAR/Google Play Services |
| Dữ liệu trong RAM (HashMap) thay vì SQLite | 72k dòng, tra O(1), code đơn giản; thời gian nạp trên PDA chưa đo |
| Asset `.dat` | aapt giải nén và đổi tên `.gz` |
| Khi gọi API thì hiển thị tem của API | API tính theo customer; local có thể cũ → có cảnh báo lệch |
| Suy theo lô mặc định tắt | Giả định chưa xác nhận; dán sai tem là lỗi vận hành |
| Token không đóng gói trong APK | APK chia sẻ giữa nhiều máy; repo public |
| Khóa ký ngoài repo | Repo public |
| Người dùng chọn đưa `products.dat` (dữ liệu sản phẩm nội bộ) lên repo public | Người dùng xác nhận chấp nhận ngày 05/11/2026 |
| Circa là nguồn tra mã chính, Buymed dự phòng (v1.1.0) | Circa trả cả SKU/lô/HSD/ảnh, ~0,1–0,3 s, một khóa dùng chung cho tồn kho; người dùng chọn giữ Buymed dự phòng |
| Loại tem vẫn từ dữ liệu local khi tra qua Circa | Circa POS không trả loại tem (chỉ `is_rfid_unit`) |
| Khóa Circa không đóng gói, địa chỉ Circa cố định trong code | Repo public, APK chia sẻ; QR cài đặt lạ không đổi được nơi nhận khóa |
| Tồn kho lấy sau khi hiện loại tem, executor riêng, cache 60 s | Không làm chậm thao tác quét; quét nhiều thùng cùng SP không gọi API lặp |
| Tồn kho hiện `on_hand_qty`, đổi sang đơn vị dán tem theo `retail_units.convert_rate` | `available_qty` cấp SKU có thể 0 dù lô còn hàng (Kho Inbound) |
| Popup thay vì màn hình mới, popup không lấy focus phím | Màn hình chính vẫn nhận cả broadcast lẫn wedge khi popup đang mở; không phải tự gom phím trong popup |
| Ảnh chỉ tải khi mở popup, không cache đĩa | Ảnh PNG ~160 KB/ảnh; người dùng chỉ cần khi chạm vào |
| Khóa Nextwaves trên PDA, app gọi thẳng NW (v1.2.0) | Brief NW muốn khóa chỉ ở server, nhưng không có backend; người dùng chọn cách giống khóa Circa (17/11/2026). Khóa không trong APK/repo, `allowBackup=false`, địa chỉ NW cố định |
| Đếm thẻ NW bằng sổ kho thay vì tra từng EPC | 3+ call thay vì 1 call/EPC; tra từng EPC chỉ khi tổng lệch `rfidStock`, tối đa 200 EPC |
| Kho NW khớp theo tên kho Circa | Người dùng chọn; NW chỉ có 2 kho đã biết (Lumina, Florita); UUID nhập tay cho kho khác |
| Bỏ TRA, CAM; giữ ABC (v1.2.0) | Người dùng chọn; màn 480×800 cần chỗ cho Tồn POS/NW |

## 10. Rủi ro / lỗi đã biết

- Phần lớn đã chạy trên CT48 (mục 2b); chưa thử: camera, nhập file trên máy, quét khi popup mở.
  Rủi ro khi đổi model PDA: hành vi keyboard wedge (gửi Enter hai lần, gửi theo ký tự…), broadcast
  sai action, camera xoay/khung không khớp.
- `MainActivity` khóa executor đơn luồng trong lúc chờ nạp dữ liệu (`waitForData`): lần quét đầu tiên
  đợi đến khi nạp xong. Có thể chấp nhận được, nhưng cần đo trên PDA.
- Lịch sử và bộ đếm mất khi thoát app.
- Phiên bản ghi lặp ở `app/build.gradle` và `build_apk.sh`.
- Mật khẩu keystore mặc định ghi rõ trong code (chỉ an toàn chừng nào file `.jks` không lộ).
- API timeout cố định 6 s/12 s; chưa retry; chưa phân biệt lỗi 4xx/5xx trên UI ngoài `errorCode`.
- Không có cơ chế cập nhật dữ liệu tự động; phải nhập tay hoặc build lại APK.
- ~~`HistoryAdapter` hiển thị "CHƯA CH"~~ — v1.1.0 hiện "CHƯA CẤU HÌNH" (chip 2 dòng).
- Khóa Circa `ck_u_…` là khóa **cá nhân** của người dùng (quyền "Người xem", thấy 33 kho); mọi PDA
  dùng chung khóa đó. Nên xin khóa tài khoản dịch vụ. Endpoint Circa không có tài liệu chính thức,
  có thể đổi mà không báo.
- Circa trả HTTP 500 cho mã QR không tồn tại → không phân biệt được với sự cố server.
- Quét wedge khi popup đang mở dựa vào `FLAG_NOT_FOCUSABLE` (phím đi xuống cửa sổ màn hình chính)
  — chưa thử trên máy thật; nếu model nào không nhận, đóng popup rồi quét (broadcast không bị ảnh hưởng).
- Ảnh giải mã ARGB_8888 ~720 px (~2 MB/ảnh trong RAM, cache ≤ 8 MB); chưa đo trên PDA RAM thấp.
- Khóa Nextwaves nằm trên mọi PDA (SharedPreferences); PDA bị root / mất máy thì lộ khóa → đổi khóa
  trên NW. Endpoint NW dùng ở đây không có tài liệu chính thức về sổ kho; thuật toán đếm dựa trên
  brief (đã đối chiếu 7 SP ở Lumina/Florita), có thể sai nếu NW đổi cách ghi sổ.
- Sản phẩm bán chạy có sổ kho lớn: mỗi 1.000 dòng là 1 call (tối đa 50 trang); tra từng EPC khi lệch
  có thể tới 200 call. Chưa đo thời gian trên PDA / mạng kho.

## 11. Backlog đề xuất (theo thứ tự)

**P0 — cần người dùng**
- A0. ~~Cài 1.1.0 lên PDA, chọn kho, quét mã thật, popup + ảnh~~ — **xong 16/11/2026** (mục 2b).
  Còn lại với 1.2.0 (`dist/rfid-tem-check-1.2.0.apk` trên máy build, cài đè): giao diện gọn mới,
  Tồn NW ở kho Lumina/Florita (mạng kho, thời gian đếm), kho khác hiện "chưa nối kho Nextwaves"; cuộn lịch sử, chạm dòng lịch sử, XÓA
  LỊCH SỬ, LÀM MỚI, đổi kho, quét mã mới khi popup đang mở và sau khi đã cuộn xuống (wedge và
  broadcast). Ghi lại phiên bản Android của CT48 (Cài đặt → Thông tin điện thoại).
- A1. Người dùng cài APK lên PDA, cấu hình token, thử: quét wedge/broadcast/camera, tra
  `1101363`, tra mã QR thật online rồi offline lần 2, nhập file dữ liệu. Thu thập: model PDA, phiên
  bản Android, ảnh màn hình lỗi.
- A0b. Thử 1.3.0 trên PDA (`dist/rfid-tem-check-1.3.0.apk`, cài đè): TÌM ID → 4751 ở kho LUMINA có
  hiện "Theo lô" và Tồn POS / Tồn NW không; bấm LỊCH SỬ TỒN KHO 30 NGÀY — **ra số liệu hay báo khóa
  không có quyền** (mục 2e); thử một SP đã hết tồn; quét mã mới khi popup lịch sử đang mở.
- A0c. Thử 1.4.0 trên PDA (`dist/rfid-tem-check-1.4.0.apk`, cài đè): đổi POS (Tam Viet → Lumina → một
  kho khác) xem Tồn NW tự chạy và ghi đúng tên kho; popup → DS THẺ (SP nhiều thẻ, ví dụ 2013079 ở
  Lumina); quét mã mới khi danh sách đang mở. Có thể xóa ô UUID trong Cài đặt, không còn cần.
- A0d. Thử phần cấu hình tem của 1.4.0 trên PDA (mục 2g): quét 2009922 xem loại tem + đơn vị theo
  Circa; màn TEM: tìm theo ID / quét QR / tên, lưu Client 1 và Global rồi đối chiếu trang admin. Nếu
  báo "không có quyền với cấu hình tem RFID": xem khóa có `product_rfid.view / manage / master_manage`.
- A0e. Thử 1.5.0 trên PDA (`dist/rfid-tem-check-1.5.0.apk`, cài đè; mục 2h): mở app có mạng → header
  chạy "đồng bộ n%" rồi thành "73.0xx SP · Circa dd/MM" (ghi lại mất bao lâu); Cài đặt → khu đồng bộ ghi
  kết quả; quét một tem `qr.v2.circa.vn/item/…` và một tem EPC → dòng Parent QR, popup có UID / EPC;
  quét tem `thuocsi.vn/qr/…` → Parent QR là chính mã đó.
- A0f. Thử 1.6.0 trên PDA (mục 2i): TÌM ID `16731` → KHÔNG DÁN TEM màu tím, 3 bíp + rung, bộ đếm "Không
  dán" tăng; một SP ngoài danh sách vẫn như cũ; Cài đặt → mục danh sách (55 SP, tải lại được) và mục
  phiên bản; quét mã QR trang tải → tải APK → cài đè (ghi lại PDA có hỏi quyền gì không).
- A0j. Hàng thất lạc (mục 2j; APK 1.6.1 và web 0.2.2 đã đăng 23/12/2026): PDA đang chạy 1.6.0 có hiện "Có
  bản mới 1.6.1" và cài đè được không; rồi thử ở kho BEVERLY: TÌM ID `879872` → "Tồn POS: 0 miếng · thất lạc 40 miếng", không có danh
  sách Theo lô; TÌM ID `2271` → "100 viên · thất lạc 25 viên", popup chi tiết có vị trí Kho thất lạc, lịch
  sử có dòng "Chuyển sang thất lạc" ngày 16/12. Số liệu là của ngày 23/12/2026, có thể đã đổi.
- A0i. Thử web 0.2.1 trên iPhone đã báo lỗi ngày 16/12 (Safari, kho BEVERLY, tem `1797056869644B91`),
  sau khi bản này lên GitHub Pages: Cài đặt hiện "web 0.2.1" trở lên; hình camera lấp đầy ô vuông, không còn dải
  đen hai bên; quét ở 1x ra TEM GẬP · HỘP, SP 1885; bấm 2x rồi quét lại. Nếu hình vẫn là dải hẹp thì
  Safari báo sai `videoWidth` / `videoHeight`, bản sửa chưa đủ (`docs/WEB.md`, mục "web 0.2.1").
- ~~A0h. Tự đồng bộ danh sách từ sheet (mục 2i)~~ Xong 15/12/2026: người dùng thêm secret
  `NO_RFID_SHEET_URL` và chạy tay workflow (run `49596230571`): mọi bước đạt, bot commit "rev 2, 56 SP
  (thêm 1, bớt 0)", `pages.yml` được gọi và đạt, danh sách trên Pages lên rev 2 (có ID `15016`). Chưa
  thấy: một vòng chạy theo lịch, và các nhánh dừng (sheet lỗi, thay đổi quá lớn) trên GitHub thật.
- ~~A0g. Người dùng quyết nơi / cách đăng APK~~ Xong 15/12/2026: đăng APK có khóa (mục 2i, đoạn "ĐỌC
  TRƯỚC KHI ĐĂNG"). Mỗi bản sau vẫn phải hỏi lại trước khi đăng.
- A2. Hỏi đội QR/backend: (a) in được `?p=<productId>` vào QR không; (b) giả định "cùng 13 số đầu +
  machineCode = cùng sản phẩm" đúng không; (c) có endpoint nhẹ `code → productId` không.

**P1 — dev**
- B1. ~~Dựng đường build được kiểm chứng~~ — **xong 08/11/2026** bằng GitHub Actions (mục 7d).
  Secret khóa release đã thêm, CI ra bản `-release` cài đè được. Còn lại: lần phát hành tới dùng APK
  từ CI, tăng `versionCode`/`versionName` ở **cả** `app/build.gradle` và `build_apk.sh`.
- B2. Sửa lỗi phát sinh từ A1.
- B3. Lưu lịch sử quét (SQLite) và xuất CSV (mã, product, tem, thời gian, nguồn) để đối soát.
- B4. Tìm sản phẩm theo tên (ô tìm kiếm) cho trường hợp tem/QR hỏng. (v1.3.0 mới có tìm theo product ID.)
- B5. Gom phiên bản về một chỗ (ví dụ `version.properties` dùng chung cho Gradle và script); chuyển
  mật khẩu keystore sang biến môi trường/`keystore.properties` (gitignored).
- B6. Unit test cho `Resolver` (tách interface cho cache/settings/api).
- B7. ~~Đưa đường build Windows (mục 7e) vào `tools/`~~ — **xong v1.3.0** (`tools/build_win.sh`).
- B8. Đưa cột `volumes` (quy cách) của file dữ liệu mới vào app để popup có quy cách cả khi offline
  (đổi định dạng TSV thành 5 cột, `ProductStore` đọc được cả 4 và 5 cột).

**P2**
- C1. ~~Tự cập nhật dữ liệu từ URL~~: bảng loại tem đã tự đồng bộ từ Circa (v1.5.0), danh sách không dán
  tem tự tải từ GitHub Pages (v1.6.0, mục 2i).
- C2. Hiển thị thêm `countQr`/số tem khi đã gọi API (API có sẵn).
- C3. Chế độ "chỉ offline" rõ ràng, thống kê tỷ lệ cache hit / số lần gọi API.
- C4. Nếu A2(a) được làm: bỏ hẳn gọi API mặc định, chỉ dùng khi QR không có `p=`.

## 12. Quy ước làm việc

- Đọc `CLAUDE.md` (quy tắc bắt buộc). Không commit secret; repo public.
- Mỗi thay đổi hành vi: thêm/sửa test nếu là logic thuần; build APK lại; ghi rõ đã kiểm chứng gì.
- Tăng `versionCode` mỗi lần phát hành APK mới; đặt tên APK theo `versionName`.
- Commit/push chỉ khi người dùng yêu cầu. Nhánh mặc định `main`.
- Người dùng dùng tiếng Việt; trả lời và viết UI bằng tiếng Việt.
