# RFID Tem Check (Android / PDA)

Chọn kho Circa → quét mã QR Buymed → ra ngay loại tem RFID (**TEM THƯỜNG** / **TEM GẬP**) và đơn vị
dán tem của sản phẩm, kèm tên, product ID, mã QR, lô/HSD, SKU, **Tồn POS** (Circa POS, kho đang
chọn) và **Tồn NW** (số thẻ EPC còn tồn trên Nextwaves). Chạm vào kết quả hoặc một dòng lịch sử để
xem **ảnh sản phẩm** và tồn theo vị trí / lô.

Từ 1.4.0 loại tem + đơn vị dán tem đọc **trực tiếp từ Circa** (cấu hình Client, chưa có thì Global);
dữ liệu local là dự phòng khi mất mạng / không có khóa. Từ 1.5.0 dữ liệu local **tự đồng bộ từ cấu
hình Global của Circa mỗi 24 giờ** (chạy nền; Cài đặt có nút "Đồng bộ từ Circa ngay"), không cần nhập
file nữa; bảng đóng gói sẵn trong APK (72.394 sản phẩm, 15/11/2026) chỉ dùng tới lần đồng bộ đầu tiên.
Khi quét còn hiện **Parent QR** — mã QR gốc của tem, dùng để map UID với EPC (tra trên Nextwaves; mã
`thuocsi.vn/qr/…` tự là Parent QR). Ngoài quét còn có: **TÌM ID** (tra theo product
ID, tồn theo từng lô), **lịch sử tồn kho 30 ngày**, danh sách thẻ EPC đang tồn, và màn **Quản lý tem
RFID** (nút TEM) để sửa loại tem + đơn vị RFID trên Circa ngay tại PDA (khóa Circa cần quyền
`product_rfid.manage`).

Khóa Circa (`ck_u_…`) không có trong APK: nạp vào PDA bằng QR cài đặt tạo từ `tools/config_qr.html`
(chạy offline) hoặc nhập ở màn Cài đặt. Khóa Nextwaves được nhúng lúc build từ file local
`BuiltinKeys.java` (không có trong repo); APK build từ repo này mà thiếu file đó thì nạp khóa NW bằng QR.

File cài: `dist/rfid-tem-check-<phiên bản>.apk` (1,9 MB, Android 5.0 trở lên, không cần Google Play).
Từ 1.2.0 APK **không còn trên GitHub** (có khóa Nextwaves): lấy file từ người build (chép qua USB), hoặc
từ 1.6.0 quét mã QR của trang tải do người build đưa (mục 2).

Từ 1.6.0: sản phẩm thuộc **danh sách không dán tem RFID** quét ra **KHÔNG DÁN TEM** (thẻ tím, 3 tiếng
bíp); danh sách tự cập nhật mỗi 24 giờ. Thay đổi từng bản: [`CHANGELOG.md`](CHANGELOG.md).

Tài liệu cho dev/agent: [`CLAUDE.md`](CLAUDE.md), [`docs/HANDOFF.md`](docs/HANDOFF.md), [`docs/API.md`](docs/API.md).

---

## 1. Lưu ý quan trọng: mã QR hiện tại KHÔNG chứa product_id

Mã `thuocsi.vn/qr/1787548411337B731` gồm:

| Phần | Giá trị | Ý nghĩa |
|---|---|---|
| `1787548411337` | 13 chữ số | thời điểm sinh mã (epoch ms) |
| `B7` | machineCode | máy in |
| `31` | số thứ tự | |

Không có product_id trong mã, nên **lần đầu gặp một mã thì phải hỏi server một lần** để biết đó là
sản phẩm nào. App giảm số lần gọi API theo thứ tự sau (cách nhanh nhất chạy trước):

1. **product_id có sẵn trong nội dung quét** (nhập tay `1101363`, hoặc QR dạng `...?p=1101363`) → tra local, ~1 ms.
2. **Mã đã quét trước đó** → lấy product_id từ cache SQLite trên máy → tra local.
3. **Suy ra theo lô in** (tùy chọn, mặc định TẮT): các mã sinh cùng một lần gọi có cùng 13 số đầu và
   cùng machineCode (ví dụ `1757563200000MC011/012/013` trong tài liệu API), nên biết một mã là suy ra
   được cả lô. Đây là giả định, cần xác nhận với đội QR trước khi bật.
4. **Hỏi Circa POS** (`/v1/pos/{kho}/qr/{mã}`, ~0,1–0,3 s, cần khóa API Circa + đã chọn kho) → ra
   product_id, SKU, lô, HSD → lưu cache → lần sau offline.
5. **Dự phòng: API check Buymed** (chỉ khi Circa không tra được và có token Buymed) → lưu cache.
   Khi dùng đường này, app hiển thị `rfidTagType` của API Buymed (vì cấu hình theo từng customer)
   và cảnh báo nếu dữ liệu local ghi khác.

Biết product_id rồi, **loại tem + đơn vị dán tem** đọc từ Circa (cache 10 phút theo sản phẩm, timeout
ngắn); không đọc được (tắt online, mất mạng, khóa không có quyền, Circa chưa cấu hình) thì dùng dữ
liệu local.

**Tồn kho** luôn là số liệu sống nên được hỏi Circa sau khi đã hiện loại tem (không làm chậm việc
quét); quét liên tiếp nhiều thùng cùng sản phẩm trong 60 giây thì dùng lại kết quả vừa hỏi.

### Hướng xử lý triệt để (đề xuất cho backend)

* **Ưu tiên: in product_id vào QR**, ví dụ `https://thuocsi.vn/qr/1787548411337B731?p=1101363`.
  Tài liệu API ghi rõ *"Query strings and fragments are stripped"*, nên API check/generate vẫn nhận
  mã như cũ, còn app này đọc được `p=` và tra **100% offline**. App đã hỗ trợ sẵn `p=`, `pid=`,
  `productId=`, `product_id=`.
* Hoặc một endpoint nhẹ chỉ trả `code → productId` (không gọi sang Circa), cache được lâu dài.
* Hoặc xuất định kỳ bảng `mã QR → product_id` cho các PO đang nhập kho để nạp vào máy.

---

## 2. Cài lên PDA

**Cách 0 — quét mã QR trang tải (từ 1.6.0, tiện nhất):** người build đưa một mã QR (in ra giấy). Quét bằng
chính app (từ 1.6.0) hoặc bằng app quét mã / camera của PDA → trang tải mở trong trình duyệt → bấm *Tải
bản cài đặt* → mở file vừa tải → *Cập nhật*. Mã QR dùng mãi cho các bản sau. Khi có bản mới, màn quét
của app hiện dòng vàng **Có bản mới x.y.z · bấm để cập nhật**; Cài đặt → *PHIÊN BẢN APP* có nút kiểm tra.

**Cách 1 — copy file:** chép `rfid-tem-check-<phiên bản>.apk` (hiện là 1.6.0) vào thư mục `Download`
của PDA qua USB, mở file bằng ứng dụng Tệp, cho phép "Cài ứng dụng không rõ nguồn gốc" khi máy hỏi.
APK có khóa Nextwaves nên đừng gửi qua kênh công khai.

**Cách 2 — adb:**

```bash
adb install -r dist/rfid-tem-check-1.6.0.apk
```

Cập nhật bản mới: cài đè, giữ nguyên dữ liệu và cài đặt (vì cùng khóa ký `signing/rfidtag-release.jks`
— **giữ file này**, mất thì phải gỡ app cũ mới cài được bản mới).
File khóa ký **không có trong repo** (repo public): chép bản bạn đang giữ vào `signing/rfidtag-release.jks`
trước khi build, nếu không bản build mới sẽ không cài đè được lên bản cũ.

---

## 3. Cấu hình lần đầu

1. Nạp **khóa API Circa POS** (`ck_u_…`): quét QR cài đặt (dưới đây) hoặc mở ⚙ → *Khóa API Circa*.
2. App tự mở màn hình **Chọn kho** (danh sách kho trên Circa POS, tìm theo tên/mã POS, gõ không dấu
   được). Đổi kho bất cứ lúc nào: chạm dòng **Kho: …** ở đầu màn hình.
3. Quét.

| Mục (⚙ Cài đặt) | Mặc định | Ghi chú |
|---|---|---|
| Khóa API Circa | trống | chỉ gửi tới `api.v2.circa.vn` |
| Kho | chưa chọn | nút *Chọn kho* |
| Tra cứu online | bật | tắt = chỉ offline (không tra mã mới, không xem tồn kho) |
| API Buymed: base URL | `https://open-apis.buymed.com` | dự phòng; staging: `https://open-apis.stg.buymed.tech` |
| API Buymed: Authorization | trống | dán chuỗi `Basic ...`; để trống nếu chỉ dùng Circa |
| customerId | `32145` | dùng cho API Buymed |
| Suy ra theo lô in | tắt | xem mục 1 |

**Cấu hình nhiều máy bằng 1 mã QR:** mở `tools/config_qr.html` bằng trình duyệt trên máy tính (chạy
offline, không gửi khóa đi đâu), dán khóa Circa (và token Buymed nếu muốn dự phòng), bấm **Tạo mã
QR**, rồi quét mã trên màn hình bằng app trên từng PDA. Cũng có thể tự tạo QR có nội dung dạng:

```
RFIDCFG:{"circaKey":"ck_u_xxxx"}
RFIDCFG:{"circaKey":"ck_u_xxxx","baseUrl":"https://open-apis.buymed.com","token":"Basic xxxx","customerId":32145}
```

Mã này chứa khóa API, chỉ hiện/in ra khi cần và hủy sau khi dùng. Địa chỉ Circa cố định trong app,
QR chỉ đổi được khóa. QR đổi `baseUrl` Buymed mà không kèm `token` sẽ tự xóa token đang lưu, để một
mã QR lạ không lừa app gửi token sang server khác. Khóa `ck_u_…` là khóa cá nhân (gắn tài khoản
người tạo); nếu có tài khoản dịch vụ thì nên đổi sang.

### Màn hình quét

* Hàng quét: ô nhập + **TÌM ID** (bàn phím số, tra theo product ID) + **ABC** (bàn phím chữ) +
  **TEM** (mở màn Quản lý tem RFID).
* Thẻ màu: **TEM THƯỜNG** (xanh lá) / **TEM GẬP** (cam) + *Dán tem trên: HỘP*.
* Khung trắng bên dưới: tên, ID · QR, Parent QR, Lô · HSD, SKU, **Tồn POS: 3.312 viên = 3 hộp** (đổi theo đơn
  vị dán tem), **Tồn NW: 31 thẻ**, cảnh báo. Tra theo product ID thì có thêm khối **Theo lô** (lô ·
  HSD · SKU · vị trí · số lượng). Chạm vào để mở popup.
* Nút **LỊCH SỬ TỒN KHO 30 NGÀY**: tồn đầu kỳ, nhập, xuất, tồn hiện tại và từng giao dịch.
* Lịch sử (200 lần quét gần nhất, mất khi thoát app): chạm một dòng để mở lại popup của lần quét đó.
* Popup: ảnh sản phẩm (chạm để xem ảnh tiếp theo), quy cách, SKU, lô/HSD, đơn vị trên QR, đơn vị dán
  tem và nguồn cấu hình tem, thời điểm và kho lúc quét, Tồn POS theo vị trí và lô, Tồn NW kèm **DS
  THẺ** (danh sách EPC đang tồn), các nút **LỊCH SỬ**, **LÀM MỚI**, **SỬA CẤU HÌNH TEM ›**. Đang mở
  popup mà quét mã mới thì popup tự đóng và tra mã mới.

### Màn Quản lý tem RFID (nút TEM)

Bản PDA của trang `quan-ly-product-tag` trên Circa admin. Quét QR trên thùng / hộp, hoặc bấm ABC để
nhập product ID hay tên sản phẩm → chọn **Tem thường / Tem gập** và **đơn vị RFID** → **LƯU**. Phạm
vi **CLIENT n** (chỉ chuỗi của khóa) hoặc **GLOBAL** (mặc định cho mọi chuỗi; chỉ hiện với Client 1,
hỏi lại trước khi lưu). Lưu lỗi thì dải đỏ ghi mã HTTP và lý do; 403 nghĩa là khóa Circa trên máy
không có quyền `product_rfid.manage` / `master_manage`.

### Máy quét của PDA

* **Kiểu bàn phím (keyboard wedge):** mặc định trên đa số PDA. Cần cấu hình máy quét gửi
  **Enter** (hoặc Tab) sau mỗi mã.
* **Kiểu broadcast:** app tự nhận các action phổ biến của Urovo, iData, Newland, Chainway, Honeywell.
  Với Zebra DataWedge: tạo profile cho app, bật *Intent output*, action `com.buymed.rfidtag.SCAN`,
  delivery *Broadcast intent*. Máy khác: nhập action / tên extra vào Cài đặt.
* **Camera:** nút `CAM` đã bỏ từ 1.2.0 (mã quét camera vẫn còn trong app, chưa có nút mở).
* Nút `ABC` bật bàn phím ảo; `TÌM ID` bật bàn phím số để gõ product_id.

Âm báo: tem thường = 1 bíp, tem gập = 2 bíp, lỗi/không có dữ liệu = âm dài + rung.

---

## 4. Cập nhật dữ liệu tem

**Không cần build lại app:** Cài đặt → *Nhập dữ liệu* → chọn file trên máy. Nhận được:

* `.xlsx` xuất từ hệ thống (cột `product_id`, `type_tag` hoặc `type_tag_label`, `rfid_unit_name`,
  `product_name`, không phân biệt thứ tự cột). File 19 MB có thể mất 1–2 phút trên PDA yếu.
* `.tsv.gz` tạo bằng script dưới đây (1,5 MB, nhập vài giây). Nên dùng cách này.
* `.csv` / `.tsv` / `.json` (mảng object, cùng tên trường).

```bash
pip install openpyxl
```

```bash
python3 tools/xlsx_to_tsv.py loai_tem_rfid_global_san_pham.xlsx products.tsv.gz
```

**Danh sách không dán tem RFID** (`web/data/no-rfid.json`, dùng chung với bản web): không sửa tay. Chỉ cần
sửa Google Sheet: mỗi giờ GitHub Actions (`no-rfid-sync.yml`) đọc cột `product_id` của sheet, thấy khác thì
tự cập nhật file và đưa lên trang. PDA tự tải bản mới trong vòng 24 giờ (hoặc Cài đặt → *Tải lại danh
sách ngay*), bản web nhận ở lần mở trang sau. Cài một lần: thêm secret `NO_RFID_SHEET_URL` trong Settings →
Secrets and variables → Actions, giá trị là link trên thanh địa chỉ khi đang mở đúng tab danh sách (link
phải có `gid=...`). Dòng không phải product ID, hoặc thay đổi quá lớn trong một lần (bớt hơn 1/5 danh
sách và hơn 5 sản phẩm, hoặc thêm hơn 100 sản phẩm), thì tác vụ dừng, báo lỗi qua email của GitHub và
danh sách giữ nguyên; sheet đúng thì chạy tay workflow với ô *force*. Cập nhật bằng tay vẫn được:
`node tools/no_rfid_update.mjs <file>` rồi commit + push.

**Đổi dữ liệu đóng gói sẵn trong APK:** xuất ra `app/src/main/assets/products.dat`, sửa
`builtin_data_date` trong `app/src/main/res/values/strings.xml`, tăng `VERSION_CODE`/`versionCode`, build lại.

---

## 5. Build lại APK

**GitHub Actions (không cần cài gì):** mỗi lần push hoặc mở PR vào `main`, workflow
[`.github/workflows/build.yml`](.github/workflows/build.yml) chạy test và build APK. Muốn build tay
thì vào tab **Actions** → **Build APK** → **Run workflow**. Tải APK: mở lần chạy → mục **Artifacts**
→ `rfid-tem-check-<phiên bản>-<commit>-<release|debug>` (file zip chứa APK và `SHA256SUMS.txt`,
giữ 30 ngày).

* Đuôi `debug`: ký bằng khóa tạm của CI, **mỗi lần build một khóa khác**. Chỉ dùng để thử: phải gỡ
  bản đang cài trên máy rồi mới cài được (mất cache mã QR và cài đặt).
* Đuôi `release`: ký bằng khóa thật, cài đè được lên bản cũ. Muốn có bản này thì thêm secret ở
  *Settings → Secrets and variables → Actions*:
  * `RELEASE_KEYSTORE_BASE64`: nội dung file khóa dạng base64. Tạo trên Windows:
    `[Convert]::ToBase64String([IO.File]::ReadAllBytes("signing\rfidtag-release.jks")) | Set-Clipboard`
  * `RELEASE_KEYSTORE_PASSWORD`: chỉ cần nếu mật khẩu khác mặc định trong `app/build.gradle`.

**Android Studio / Gradle** (máy có mạng tới Google): mở thư mục này, hoặc

```bash
./gradlew assembleRelease
```

APK ra ở `app/build/outputs/apk/release/`.

**Không có Android SDK** (Ubuntu/Debian, chỉ cần mấy gói apt) — đây là cách đã dùng để build
`dist/rfid-tem-check-1.0.0.apk`:

```bash
sudo apt-get install -y openjdk-17-jdk aapt zipalign dalvik-exchange apksigner
```

```bash
./build_apk.sh
```

**Windows (Git Bash), không cần Android SDK / Gradle** — cách đang dùng để build các bản từ 1.1.0;
cần các tool đã dựng sẵn trong `.build-cache/` (xem `docs/HANDOFF.md` mục 7e) và khóa ký trong `signing/`:

```bash
tools/build_win.sh        # test + APK ký khóa release -> dist/
tools/build_win.sh test   # chỉ biên dịch + test
```

Test logic (parse QR, đọc Excel, đọc phản hồi API Circa / Nextwaves, lịch sử tồn kho, cấu hình tem):

```bash
./gradlew test -Prfid.xlsx=/duong/dan/loai_tem_rfid_global_san_pham.xlsx
```

---

## 6. Cấu trúc mã

```
app/src/main/java/com/buymed/rfidtag/
  MainActivity.java       màn hình quét: nhận wedge / broadcast / camera, hiển thị, lịch sử
  ScanDetailDialog.java   popup chi tiết một lần quét: ảnh, thông tin, Tồn POS theo vị trí/lô, Tồn NW + DS thẻ
  StockHistoryDialog.java popup lịch sử tồn kho 30 ngày
  TagConfigActivity.java  màn Quản lý tem RFID: sửa loại tem + đơn vị RFID trên Circa (Client / Global)
  StoreActivity.java      chọn kho Circa
  Resolver.java           luồng tra: product_id → cache mã → cache lô → Circa → Buymed; cấu hình tem, tồn kho
  CircaClient.java        Circa API: kho, mã QR → sản phẩm, tồn kho, chi tiết, lịch sử tồn, cấu hình tem RFID
  NextwavesClient.java    Nextwaves API: bảng kho POS → NW, đếm thẻ EPC còn tồn theo sổ kho
  ImageLoader.java        tải ảnh sản phẩm (thu nhỏ, cache RAM)
  QrParser.java           tách mã QR / product_id từ nội dung quét
  ProductRepository.java  bảng product → tem trong RAM (asset hoặc file đã nhập)
  ProductStore.java       đọc/ghi định dạng TSV gzip
  TableImporter.java      nhập CSV/TSV/XLSX
  DataImporter.java       chọn định dạng file + nhập JSON
  ScanCache.java          SQLite: mã QR → product_id (+ SKU, lô, HSD), lô in → product_id
  ApiClient.java          POST /api/v1/circa/rfid-qr/check (Buymed, dự phòng)
  NoTagList.java          danh sách sản phẩm không dán tem: đọc file, kiểm, chọn bản mới hơn
  NoTagStore.java         bản đóng gói + bản tải lại mỗi 24 giờ từ GitHub Pages
  UpdateChecker.java      kiểm tra bản mới mỗi 24 giờ, mở trang tải (UpdateInfo: đọc version.json)
  PublicFile.java         GET https cho hai file công khai trên, lịch 24 giờ / 1 giờ
  Settings*.java          cài đặt
  CameraScanActivity.java quét bằng camera (Camera1 + ZXing core)
app/src/main/assets/products.dat   dữ liệu đóng gói sẵn (gzip TSV)
tools/xlsx_to_tsv.py               chuyển Excel → dữ liệu app
tools/config_qr.html               tạo QR cài đặt (khóa Circa / token Buymed), chạy offline
build_apk.sh                       build APK không cần Android SDK (Linux/WSL)
tools/build_win.sh, ApkSign.java   build + ký APK trên Windows (Git Bash)
web/data/no-rfid.json              danh sách không dán tem (asset của APK và dữ liệu của bản web)
tools/no_rfid_update.mjs           cập nhật danh sách đó từ cột product_id (bằng tay)
tools/no_rfid_sync.mjs             đọc Google Sheet và cập nhật danh sách (workflow no-rfid-sync.yml chạy mỗi giờ)
tools/publish_apk.mjs              đăng APK + trang tải + version.json (update_page.html, ApkCert.java, QrPng.java)
CHANGELOG.md                       thay đổi từng bản của app PDA (trang tải lấy "có gì mới" từ đây)
```

Viết bằng Java thuần, không dùng AndroidX, chỉ phụ thuộc `com.google.zxing:core`, nên chạy được
trên PDA đời cũ (Android 5+) và APK nhỏ.
