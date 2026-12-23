# Bản web cho điện thoại (thư mục `web/`)

Tài liệu sống của bản web. Sửa hành vi hay kiến trúc của `web/` thì sửa file này trong cùng patch;
thay đổi người dùng thấy được thì ghi `web/CHANGELOG.md`.

## Vì sao có bản web

Kho cần dùng app trên điện thoại (iPhone và Android) mà không lên App Store. Bản web mở bằng trình
duyệt, quét bằng camera điện thoại thay cho đầu quét của PDA. Người dùng chọn hướng "web tĩnh trên GitHub
Pages, khóa API nằm trên từng máy" ngày 05/12/2026. Không có server riêng: Circa và Nextwaves đều cho
trình duyệt gọi thẳng (đã kiểm preflight thật 05/12/2026, và đã chạy cả luồng trên Edge với khóa thật).

## Nguyên tắc

- HTML + ES module thuần. Không framework, không npm, không bước build, không tải gì từ CDN lúc chạy.
- **Không nhúng khóa API vào code** (repo và trang đều công khai). Khóa vào máy qua link cài đặt (mục
  dưới), lưu trong `localStorage` của máy đó.
- Không có bảng sản phẩm đóng gói và không có service worker: mã QR không chứa product ID nên bản web
  luôn cần mạng; loại tem đọc thẳng từ cấu hình tem của Circa mỗi lần quét (nhớ 10 phút mỗi sản phẩm).
  Ngoại lệ duy nhất (từ web 0.2.0): danh sách sản phẩm không dán tem `web/data/no-rfid.json`, một file
  nhỏ chỉ có product ID, dùng chung với app PDA.
- Không đổi URL / hash khi trang đang chạy (iOS có thể thu lại quyền camera khi hash đổi).
- Chạy trên mọi điện thoại, không chỉnh riêng cho một đời máy: tính năng như phóng to chỉ dùng khi máy
  báo có.
- Chữ giao diện tiếng Việt, không dùng gạch ngang dài. Comment trong code tiếng Anh.

## Thành phần

| File | Việc |
|---|---|
| `web/index.html`, `web/app.css`, `web/manifest.webmanifest` | Khung trang, giao diện, khai báo "Thêm vào Màn hình chính" |
| `web/js/app.js` | Khởi động: ghép các phần thật rồi chạy controller. `?demo=1` chạy dữ liệu mẫu, không gọi mạng |
| `web/js/controller.js` | Điều khiển: thứ tự khởi động, camera, hàng đợi quét, nạp tồn kho / NW / Parent QR, popup, đổi kho, cài đặt. Mọi phụ thuộc truyền vào nên test được bằng Node |
| `web/js/dom.js` | Lớp DOM mỏng: nhận dữ liệu hiển thị từ `view.js`, chỉ dùng `textContent` |
| `web/js/view.js` | Logic hiển thị thuần (không DOM): chữ, màu, tiếng bíp của từng trạng thái. Chữ lấy theo app PDA |
| `web/js/result.js` | Mô hình kết quả một lần quét (như `LookupResult.java`) + trạng thái riêng của web `TAG_UNKNOWN` |
| `web/js/resolver.js` | Luồng tra cứu (như `Resolver.java`): mã quét → sản phẩm → loại tem; tồn kho, NW, Parent QR, lịch sử; các bộ nhớ tạm |
| `web/js/settings.js` | Cài đặt lưu trên máy (như `Settings.java`), đọc / tạo link cài đặt |
| `web/js/circa.js`, `nextwaves.js`, `qrparser.js` | Viết lại `CircaClient`, `NextwavesClient`, `QrParser` với cùng tên hàm và cùng kết quả |
| `web/js/scanner.js` | Nạp bộ đọc mã, vòng quét camera, chống đọc lặp, vùng cắt |
| `web/js/notag.js` | Danh sách sản phẩm không dán tem (như `NoTagList.java` + `NoTagStore.java`): đọc `data/no-rfid.json` của chính trang, giữ bản tốt gần nhất trong `localStorage` |
| `web/data/no-rfid.json` | Danh sách đó. Không sửa tay: workflow `no-rfid-sync.yml` tự đồng bộ mỗi giờ từ Google Sheet của người dùng (`tools/no_rfid_sync.mjs`, bot commit file rồi gọi `pages.yml`; chi tiết `docs/HANDOFF.md` mục 2i), hoặc cập nhật tay bằng `tools/no_rfid_update.mjs`. App PDA đóng gói cùng file này |
| `web/js/feedback.js` | Tiếng bíp bằng Web Audio: `single` (tem thường), `double` (tem gập), `triple` (không dán tem), `error`, `ack` |
| `web/vendor/zxing-wasm/` | Thư viện đọc mã zxing-wasm 3.1.8 (MIT), chép nguyên từ npm, không sửa |
| `web/camera-test.html` | Trang thử camera (đo, gửi khung hình về máy build khi đọc trượt) |
| `web/test/` | Test chạy bằng Node |
| `tools/web_serve.mjs` | Máy chủ thử tại chỗ, chỉ nghe trên 127.0.0.1. `--frames <thư mục>` nhận khung hình trang thử gửi về |
| `.github/workflows/pages.yml` | Chạy test, quét khóa lọt vào `web/`, đưa `web/` (bỏ `test/`) lên GitHub Pages |

## Link cài đặt (cách đưa khóa vào máy)

- Dạng: `https://<trang>/#k=<base64url của JSON>`. JSON dùng cùng tên trường với QR cài đặt của app PDA:
  `circaKey`, `nwKey`, tùy chọn `storeId` + `storeCode` + `storeName` + `clientId`, `nwWarehouseId`.
- Phần sau dấu `#` không gửi lên máy chủ nào. Trang đọc, lưu vào máy, hiện màn "Đã cài đặt xong" (chỉ
  hiện phần đầu của khóa), bấm BẮT ĐẦU QUÉT thì tải lại trang với địa chỉ sạch (khóa rời thanh địa chỉ
  và nút Quay lại) rồi mới bật camera. Link vẫn có thể còn trong lịch sử duyệt web của máy và trong
  tin nhắn đã gửi: coi link như mật khẩu.
- Trang đang mở mà dán link cài đặt mới vào cùng tab thì trang tự tải lại để áp dụng.
- **App mở từ Màn hình chính của iPhone có bộ nhớ riêng, tách khỏi Safari** (chưa kiểm trên máy thật), và
  link chạm trong tin nhắn luôn mở bằng Safari. Cách cài cho app trên Màn hình chính: hiện link cài đặt
  thành mã QR trên màn hình máy tính rồi bấm QUÉT QR CÀI ĐẶT trong app (app nhận cả link cài đặt lẫn QR
  cài đặt của PDA). Mã QR đó cũng là khóa: không chụp, không gửi đi.
- Tạo link trên máy build (không commit, không dán vào tài liệu):
  `node -e "import('./web/js/settings.js').then(m=>console.log(m.buildSetupLink('https://<trang>/',{circaKey:process.env.CK,nwKey:process.env.NK})))"`
- Ai có link là có khóa, và khóa Circa đang dùng có quyền ghi: người có link sửa được cấu hình tem qua
  màn SỬA TEM (người dùng đã chọn như vậy, xem "Hành vi đã chốt"). Khóa chỉ xem sẽ làm màn SỬA TEM báo
  lỗi quyền khi lưu. Lộ link thì đổi khóa ở Circa / Nextwaves rồi gửi link mới.
- Trình duyệt chặn lưu dữ liệu (ẩn danh, chặn cookie): màn cài đặt báo rõ, app vẫn chạy tới khi đóng trang. Safari có thể xóa dữ liệu trang sau 7 ngày
  không mở (không áp dụng cho trang đã thêm vào Màn hình chính): khi đó mở lại link cài đặt.

## Hành vi đã chốt

- **Khác app PDA một điểm chính:** khi không hỏi được Circa về loại tem (mất mạng, lỗi máy chủ, khóa bị
  từ chối, bị giới hạn lượt gọi), web hiện "CHƯA LẤY ĐƯỢC LOẠI TEM", bảo quét lại, kèm tiếng lỗi, **không
  đoán** theo bảng cũ. Chỉ hiện "CHƯA CẤU HÌNH" khi mọi danh sách cần hỏi (của chuỗi, rồi Global) đều đã
  trả lời và không có loại tem. Một lần gọi hỏng không chặn các sản phẩm khác: sản phẩm chưa có trong bộ
  nhớ tạm vẫn được hỏi lại ngay ở lần quét sau.
- **Sản phẩm không dán tem (từ web 0.2.0, 15/12/2026):** sản phẩm có trong `data/no-rfid.json` hiện thẻ
  tím **KHÔNG DÁN TEM** ("Sản phẩm này không dán tem RFID"), 3 tiếng bíp ngắn + rung, chip lịch sử "KHÔNG
  DÁN", bộ đếm có mục "Không dán". Danh sách thắng cấu hình tem của Circa và không hỏi Circa về loại tem
  cho sản phẩm đó; tồn kho, Tồn NW, Parent QR vẫn như cũ. Trang đọc danh sách khi mở (`cache:
  "no-store"`), đọc lại sau mỗi giờ nếu còn mở; lần quét đầu chờ danh sách tối đa 8 giây. Chưa từng đọc
  được danh sách (kể cả bản lưu trong máy) thì kết quả kèm cảnh báo "Chưa tải được danh sách không dán
  tem." LÀM MỚI và lưu ở màn sửa tem không đổi trạng thái này; màn sửa tem hiện một dòng nhắc, vẫn lưu
  được. Cài đặt có dòng "DS không dán tem: 55 SP · cập nhật dd/MM/yyyy". Quy tắc đọc file giống hệt app
  PDA (cùng bộ ca thử `web/test/fixtures/notag-cases.json`).
- Cấu hình tem của chuỗi (Client) và Global được hỏi song song cho nhanh; chuỗi có thì dùng của chuỗi.
- Không có: API Buymed dự phòng, nhập file, đồng bộ Global, chế độ không mạng.
- **Màn sửa cấu hình tem ("Quản lý tem RFID", từ 05/12/2026): chỗ duy nhất bản web GHI lên Circa.** Mở
  bằng nút SỬA TEM ở màn quét (lấy luôn sản phẩm vừa quét) hoặc SỬA CẤU HÌNH TEM trong popup; trong màn có ô
  tìm theo product ID hoặc tên. Chọn phạm vi CLIENT n / GLOBAL (nút GLOBAL chỉ hiện khi client là 1, như
  PDA), loại tem, đơn vị dán tem; dòng "Sẽ đổi: ..." cho thấy trước thay đổi. Lưu Client là lưu ngay; lưu
  Global phải qua bước xác nhận trong trang. Thoát khi chưa lưu thì hỏi lại. Lưu xong: xóa bộ nhớ tạm cấu
  hình tem của sản phẩm đó, và khi đóng màn thì kết quả đang hiện được đọc lại. Camera không quét khi màn
  này đang mở: quét ở màn chính, thấy loại tem hiện tại, rồi bấm SỬA TEM.
- Người dùng quyết định ngày 05/12/2026: giữ khóa Circa hiện tại (có quyền ghi) trong một link cài đặt
  dùng chung; ai có link đều sửa được cấu hình tem.
- Mã đã tra trong phiên được nhớ (500 mã), quét lại không gọi tra mã lần nữa. Tồn kho nhớ 60 giây, lần
  in (Parent QR) nhớ cả phiên. Đổi kho, đổi khóa hay xóa cài đặt thì xóa hết bộ nhớ tạm.
- **Tồn POS không tính hàng thất lạc (web 0.2.2, giống PDA 1.6.1):** hàng ở vị trí `WH-MISSING` ("Kho
  thất lạc") bị trừ khỏi Tồn POS và ghi riêng "· thất lạc N"; "Theo lô" không hiện lô thất lạc; lịch sử tồn
  kho bỏ các dòng ở kho thất lạc, dòng xuất khỏi kệ ghi "Chuyển sang thất lạc". Quy tắc và lý do ở
  `docs/HANDOFF.md` mục 2j.
- Các lần quét xử lý lần lượt theo thứ tự. Mạng chậm mà đã quét mã mới thì kết quả của mã cũ chỉ vào
  lịch sử, không chiếm thẻ kết quả và không kêu: thẻ luôn là của mã quét sau cùng. Kết quả không còn trên
  màn hình thì không gọi thêm tồn kho.
- Khi đang mở popup, màn cài đặt hoặc ô TÌM ID thì camera không nhận mã mới (khác PDA: điện thoại hay
  nằm cạnh nhiều tem, đọc nhầm sẽ đóng mất popup).
- Nội dung QR cài đặt / link cài đặt không bao giờ hiện lên màn hình hay vào lịch sử quét.
- Camera: mở trang là tự bật; rời trang thì tắt, quay lại thì tự bật lại (lỗi thì hiện nút BẬT CAMERA).
  Xin hình 1920×1080, chỉ đọc vùng vuông giữa (60% cạnh ngắn, tối đa 1600 px), đúng bằng khung ngắm; khung
  camera trên màn hình là hình vuông nên khung ngắm khớp vùng đọc. Chỉ đọc mã QR, chế độ đọc kỹ.
  **Từ web 0.2.1 thẻ `<video>` được đặt đúng tỉ lệ của khung hình camera** (`view.js videoBox`, `dom.js`
  gán lại ở các sự kiện `loadedmetadata` / `resize`), căn giữa và để ô vuông cắt bớt: không còn dựa vào
  `object-fit: cover`. Lý do: ngày 16/12/2026 trên iPhone hình hiện nguyên khung thành dải dọc hẹp, khung
  ngắm (60% ô vuông) rộng gấp khoảng 1,8 lần vùng đọc thật, mã nằm lệch tâm trong khung thì không đọc được.
- Máy báo phóng to được từ 2x trở lên thì có nút 1x / 2x trên khung camera, nhớ lựa chọn. **Mặc định 1x từ
  web 0.2.1** (trước là 2x): lần thử đạt trên máy thật ngày 05/12 là ở 1x, còn lỗi ngày 16/12 xảy ra khi
  đang ở 2x mặc định. Camera đang ở đúng mức cần thì không gọi `applyConstraints` nữa.
- Dòng nhắc "Giữ máy cách tem khoảng 20 cm" luôn hiện trên khung camera (lý do ở mục kiểm).
- Chống đọc lặp tính theo lần **nhìn thấy** cuối: mã nằm yên trong khung chỉ báo một lần; rời khung
  2 giây rồi quay lại mới báo lần nữa.
- Giữ màn hình sáng khi đang quét nếu máy hỗ trợ. Tiếng chỉ kêu sau lần chạm đầu tiên (quy định của
  trình duyệt). Có rung khi kết quả không phải loại tem (máy hỗ trợ rung).
- Không hỗ trợ iPhone đang bật Chế độ Phong tỏa (không có WebAssembly); trang báo rõ lý do.
- Mọi cuộc gọi Circa dùng `cache: "no-store"` để không bao giờ hiện tồn kho cũ từ bộ nhớ trình duyệt.

## Lệnh

```bash
node tools/no_rfid_update.mjs <file | ->   # cập nhật danh sách không dán tem từ cột product_id (--check: chỉ kiểm)
node --test web/test/*.test.mjs     # toàn bộ test bản web (đưa thư mục thay cho mẫu *.test.mjs sẽ lỗi trên Node 24)
node tools/web_serve.mjs 8080       # http://localhost:8080/  (thêm ?demo=1 để xem dữ liệu mẫu)
```

Điện thoại chỉ mở camera trên trang https, nên thử trên máy thật cần một đường https trỏ về cổng trên
(hoặc bản đã lên GitHub Pages).

## Triển khai

Push lên `main` có thay đổi trong `web/` thì `pages.yml` chạy test, quét khóa rồi đưa lên Pages; pull
request đụng `web/` chỉ chạy test và quét khóa. Cần bật một lần: repo Settings → Pages → Source: **GitHub
Actions**. Thay đổi chỉ đụng `web/` không build lại APK. `.gitattributes` giữ LF cho `web/` (test có kiểm).

## Đã kiểm và chưa kiểm: web 0.2.2 (23/12/2026)

- 587 test đạt (6 bài mới về hàng thất lạc trong `circa.test.mjs` và `view.test.mjs`, cùng ca với
  `StockHistoryTest` bên PDA).
- `circa.js` và `view.js` đã sửa chạy trên phản hồi thật của Circa (kho BEVERLY): SP 879872 → "Tồn POS: 0
  miếng · thất lạc 40 miếng"; SP 2271 → "Tồn POS: 100 viên · thất lạc 25 viên", lịch sử có "Chuyển sang
  thất lạc −20" và "−5"; SP 1885 (không có hàng thất lạc) không đổi.
- Đưa lên GitHub Pages ngày 23/12/2026 cùng web 0.2.1 (hai bản chung một lần push).
- **Chưa kiểm:** trên trình duyệt / điện thoại thật (chưa mở trang xem giao diện).

## Đã kiểm và chưa kiểm: web 0.2.1 (16/12/2026)

- **Báo lỗi từ máy thật:** iPhone, Safari, kho BEVERLY, tem `1797056869644B91`: không ra kết quả. Ảnh chụp
  màn hình cho thấy hình camera là dải dọc hẹp giữa ô vuông (hai bên đen), nút 2x đang bật, mã QR nằm
  trong khung ngắm nhưng lệch về góc trái trên.
- **Loại trừ:** phần đọc mã (`scanner.js`, zxing-wasm) không đổi giữa 0.1.0 và 0.2.0; file trên Pages trùng
  repo. Trang thật 0.2.0 trên Edge chạy ẩn với camera giả chiếu đúng mã đó, kho BEVERLY: ra TEM GẬP · HỘP,
  SP 1885, không lỗi console. Vậy luồng quét của 0.2.0 không hỏng.
- **Tái hiện triệu chứng:** ép `object-fit: contain` trên bản 0.2.0 thì hình co lại thành dải, khung ngắm
  trùm ra ngoài vùng có hình (giống ảnh của người dùng); cùng điều kiện đó bản 0.2.1 vẫn lấp đầy ô vuông.
- 581 test đạt, có test mới kiểm khung ngắm trùng vùng `cropRect` với các cỡ hình ngang, dọc và vuông.
- **Chưa kiểm được:** trên chính iPhone đó. Chưa rõ vì sao Safari vẽ nguyên khung hình (nghi liên quan tới
  lệnh phóng 2x), và chưa rõ Safari có báo đúng `videoWidth` / `videoHeight` trong trạng thái đó không; nếu
  báo sai thì bản sửa này chưa đủ. Camera giả của Edge không cho hình dọc thật (ra 1080×1080).

## Đã kiểm và chưa kiểm: web 0.2.0 (15/12/2026)

- Test Node đạt hết (số bài ở báo cáo bàn giao của ngày này; thêm `notag.test.mjs`, `publish.test.mjs` và các
  bài NO_TAG trong `resolver`, `view`, `controller`, `feedback`). Bộ ca đọc file dùng chung với JUnit của PDA.
- 55 ID trong `web/data/no-rfid.json` khớp tab `List sku không dán RFID` của sheet (đọc lại 15/12/2026).
- **Chạy module thật với Circa thật (chỉ đọc, bằng Node, danh sách lấy từ máy chủ thử tại chỗ):** ID `16731`
  và `2001719` → KHÔNG DÁN TEM, màu `#6A1B9A`, bíp `triple`, **không có cuộc gọi cấu hình tem nào**; ID `4751`
  (ngoài danh sách) → TEM GẬP · HỘP theo Circa Client 1 như trước. Cùng ngày Circa Global đang ghi 41 / 55
  sản phẩm của danh sách là tem thường, 11 là tem gập: không có danh sách thì app báo sai.
- Trang `?demo=1` trên Edge chạy ẩn, khổ 390 px: mẫu "Không dán tem" hiện thẻ tím, dòng phụ, chip "KHÔNG
  DÁN", bộ đếm 4 mục; không tràn ngang, không lỗi trong console. Chữ KHÔNG DÁN TEM xuống 2 dòng ở khổ này.
- **Chưa thử:** trên điện thoại thật (tiếng 3 bíp, rung, camera quét mã thật của một sản phẩm trong danh
  sách); trang mở sẵn qua đêm có đọc lại danh sách. File danh sách trên GitHub Pages: đã có từ lần push
  15/12/2026, trùng từng byte với file trong repo.

## Đã kiểm và chưa kiểm (05/12/2026)

- Test Node: 512/512 đạt; test Java 66/66 (không đổi code Android). Logic Circa đã so với chính code Java
  trên 1.810 đầu vào (1.807 giống hệt; 3 chỗ lệch do cách sắp xếp tên kho của JDK máy bàn).
- Review độc lập (một phiên không viết code này) tìm 1 lỗi chặn, 6 lỗi lớn, 11 lỗi nhỏ; đã sửa hết kèm
  test, trừ các điểm chỉ kiểm được trên máy thật (liệt kê ở "Chưa thử"). Lỗi chặn: Global trả lỗi không
  phải lỗi mạng (429, 400, bị từ chối) từng bị hiểu là "chưa cấu hình" và nhớ 10 phút.
- So loại tem với dịch vụ thật trên 25 sản phẩm lấy mẫu từ bảng đóng gói: 20 theo cấu hình chuỗi, 1 theo
  Global, 4 chưa cấu hình (bảng cũng để trống). 5 sản phẩm bảng 15/11 ghi tem thường nay Circa ghi tem
  gập, đúng như HANDOFF đã ghi về bảng cũ.
- **Gọi dịch vụ thật (chỉ đọc) bằng Node, kho LUMINA:** `1794363702000C11` → SP 64267, tem gập · gói,
  Parent QR `1792663313190C187`, EPC `E280691500005029AFE121CF`, 12 tem · 12 đã gắn EPC;
  `B51A217125B970000000266B` → SP 1586, Parent QR `1796096258159B924`, UID = EPC; ID `4751` → tem gập ·
  hộp. Khớp kết quả app PDA ghi trong `docs/HANDOFF.md` mục 2h. Loại tem ra sau 0,1 đến 0,4 giây.
- **Cả luồng trên Edge chạy ẩn, camera giả, khóa thật:** mở link cài đặt → "Đã cài đặt xong" → địa chỉ
  sạch → chọn kho → camera tự bật → đọc mã → thẻ TEM GẬP, sản phẩm, Tồn POS, Tồn NW, Parent QR → popup
  chi tiết (ảnh, tồn theo vị trí / lô) → lịch sử tồn kho 30 ngày. Không lỗi console. Trình duyệt gọi được
  cả hai dịch vụ từ trang (CORS). Lượt hai: mở lại trang vào thẳng màn quét không cần chạm; mã QR nhỏ
  (rộng 119 điểm ảnh trên hình 1920×1080) đọc được; giữ mã 6 giây chỉ tính 1 lần; rời trang camera tắt,
  quay lại tự bật; TÌM ID; mất mạng ra "CHƯA LẤY ĐƯỢC LOẠI TEM"; xóa cài đặt phải bấm 2 lần và xóa sạch.
  Lượt ba: máy chưa cài đặt, bấm QUÉT QR CÀI ĐẶT, camera thấy link cài đặt dạng QR thì áp dụng và sang
  màn chọn kho; nội dung link không xuất hiện ở bất kỳ đâu trên trang.
- iPhone Air, Safari 27.2 (người dùng thử trang thử camera 05/12/2026, 14:24): **đạt**, hai tem RFID nhỏ
  đọc được ở 1x khi mã rộng 73 và 100 điểm ảnh. **Nguyên nhân đọc trượt trước đó là khoảng cách lấy nét**:
  đưa tem quá sát thì hình nhòe; giữ máy cách tem khoảng 20 cm thì đọc được.
- **App đầy đủ trên điện thoại thật (05/12/2026, qua link https tạm):** người dùng thử theo bảng ca thử (cài
  đặt bằng link, chọn kho, quét tem, popup, lịch sử tồn kho, TÌM ID, mở lại trang, rời trang rồi quay lại,
  mất mạng) và báo **đạt**; không nêu chi tiết từng ca hay đời máy.
- **Màn sửa cấu hình tem (thêm sau lần thử trên):** với dịch vụ thật, **chỉ đọc**: tìm
  theo ID, theo tên ("xyzal" ra SP 4751), theo mã QR; đọc cấu hình Client và Global của SP 4751 và 2006771
  (SP sau chỉ có Global); nội dung sẽ gửi khi lưu khớp mẫu trong `docs/API.md`. Trên Edge chạy ẩn: mở từ kết
  quả vừa quét, đổi loại tem + đơn vị, hỏi lại khi thoát chưa lưu, LƯU, tìm "panadol" ra 19 sản phẩm, bước
  xác nhận Global. Lệnh lưu trong các lần kiểm tự động này bị chặn tại trình duyệt thử và trả lời giả.
- **Người dùng thử màn sửa cấu hình tem trên điện thoại (05/12/2026, link https tạm), có lưu thật lên
  Circa, theo bảng 7 ca (mở từ kết quả quét, đổi, hỏi lại khi thoát, lưu Client, sửa lại như cũ, tìm theo
  tên, bước xác nhận Global) và báo "đạt tất cả"**; không nêu sản phẩm đã lưu.
- Review độc lập riêng cho màn này tìm 1 lỗi chặn, 2 lỗi lớn, 8 lỗi nhỏ; đã sửa kèm test. Các chốt an toàn
  khi lưu: (1) lệnh lưu dùng đúng khóa / chuỗi / kho của lúc đọc cấu hình; nếu cài đặt trên máy đã đổi (tab
  khác, quét QR cài đặt) thì không gửi gì, đọc lại và báo; (2) Global chỉ lưu được khi máy đang ở Client 1
  và đã qua bước xác nhận, bước xác nhận kiểm lại sản phẩm / phạm vi / lựa chọn ngay trước khi gửi; (3) khi
  màn xác nhận đang mở thì mọi nút phía sau bị khóa; (4) đang lưu thì không đóng màn, không mở sản phẩm khác;
  (5) kết quả quét về muộn không đóng màn này; (6) lưu mà không rõ kết quả (mất mạng giữa chừng, phản hồi
  hỏng) thì báo "CHƯA RÕ ĐÃ LƯU HAY CHƯA", tự đọc lại Circa và nói rõ Circa đang giữ gì; (7) mã quét không
  tra được mà tìm theo tên chỉ ra một sản phẩm thì không tự mở, người dùng phải chọn.
- **Chưa thử:** Android, mở từ Màn hình chính
  (bộ nhớ có tách khỏi Safari không, có hỏi lại quyền camera không), mặc định 2x, máy không cho web phóng
  to, 4K, tiếng bíp trên Android và sau khi app ra nền rồi quay lại, trang được khôi phục bằng nút Quay
  lại.
- **Bản trên GitHub Pages (05/12/2026, commit `19ef688`):** lần chạy đầu của `pages.yml` đạt phần test và
  quét khóa nhưng dừng ở `configure-pages` vì repo chưa bật Pages; bật Source = GitHub Actions rồi chạy lại
  thì lên. 24 file trên `https://kai-d13.github.io/PDA_RFID/` giống hệt bản commit, thư mục `test/` không
  được đưa lên, http tự chuyển sang https. Chạy lại cả luồng trên Edge chạy ẩn (camera giả, khóa thật, chỉ
  đọc) với trang thật: link cài đặt, chọn kho, quét `1794363702000C11` ra TEM GẬP · gói sau 1,3 giây, tồn
  POS, tồn NW, Parent QR, popup, lịch sử tồn kho; không lỗi console. Chưa ai thử bản này trên điện thoại.
- Mỗi cuộc gọi API từ trình duyệt có thêm một lượt hỏi trước (preflight) do máy chủ yêu cầu, nên web chậm
  hơn app PDA một nhịp mạng ở mỗi địa chỉ mới.
