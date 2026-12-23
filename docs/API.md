# API cho RFID Tem Check — tóm tắt cho dev

Từ v1.1.0 app dùng **Circa POS API** (mục A) để tra mã QR, tồn kho, ảnh; từ v1.2.0 thêm **Nextwaves** (mục C)
để đếm số thẻ EPC còn tồn ("Tồn NW"); **API Buymed RFID QR**
(mục B) chỉ còn là dự phòng khi Circa không tra được mã.

---

# A. Circa POS API (`api.v2.circa.vn`) — nguồn chính từ v1.1.0

Tìm ra từ network capture của `pos.v2.circa.vn/danh-sach-ton-kho` (15/11/2026) và gọi thử bằng
khóa API thật. Không có tài liệu chính thức; các điểm "lạ" dưới đây đều đã đo trực tiếp.

## Xác thực

| Header | Giá trị |
|---|---|
| `Authorization` | `Bearer ck_u_…` — khóa API **cá nhân** (gắn tài khoản người tạo, quyền "Người xem"). Không commit, không đóng gói vào APK |
| `X-Store-Id` | id kho (UUID) đang chọn |
| `X-Circa-App` | `pos` |
| `X-Client-Id` | `client_id` của kho (hiện là `1` = CIRCA) |

Khóa sai/hết hạn → HTTP 401 `{"success":false,"errors":[{"code":"invalid_token","message":"Token sai",…}]}`.
Envelope chung: `{"success":true,"data":…}` hoặc `{"success":false,"errors":[{code,message,status}]}`.

## Endpoint app dùng (chỉ đọc, trừ lưu cấu hình tem ở mục dưới; GET, riêng lịch sử tồn kho là POST)

| Mục đích | Endpoint | App đọc |
|---|---|---|
| Danh sách kho | `/v1/authz/me` | `data.clients[].client_id`, `data.clients[].stores[] {id, code, name}` (33 kho với khóa hiện tại) |
| Mã QR → sản phẩm | `/v1/pos/{storeId}/qr/{code}` | `product_id, product_name, sku, lot, expired_date, unit_name, image_urls[]` (~100–300 ms) |
| Tồn kho 1 sản phẩm | `/v1/inventory/admin/stock/search?query=pos_id={storeId},product_ids={id},include_negative_qty=true,&limit=50&page=1` | `list[] {sku, product_id, base_unit, on_hand_qty, available_qty, items[] {location_code, location_name, on_hand_qty, details[] {lot_date, on_hand_qty, available_qty, doc_code}}}` |
| Chi tiết sản phẩm | `/v1/pos/{storeId}/product/{id}` | `name, volumes, registration_number, image_urls[], retail_units[] {unit, convert_rate, base_unit, is_rfid_unit}` |
| Lịch sử tồn kho 1 sản phẩm (v1.3.0) | `POST /v1/inventory/history`, body `{"pos_id":"{storeId}","product_id":4751,"seller_code":"CIRCA"}` | `allocations[] {created_at, type, quantity_change_direction, base_quantity, lot_date, sku_code, ref_number, location{name}, simple_location_detail{doc_code}}` |

`code` là phần mã sau dấu `/` cuối của QR (`1764138802830C35`), app URL-encode trước khi gọi.
Tham số `query` app URL-encode cả cụm (`pos_id%3D…%2Cproduct_ids%3D…`); server nhận như bản không encode.

### Lịch sử tồn kho (`/v1/inventory/history`, từ capture POS web 22/11/2026)

- Trả **toàn bộ** giao dịch của sản phẩm trong kho từ trước tới nay (SP 4751: 45 dòng, 96 KB, ~2 KB
  mỗi dòng), mới nhất trước. **Không có lọc ngày / phân trang** — POS web cũng tải hết rồi lọc ở trình
  duyệt. App lọc 30 ngày ở máy (`CircaClient.historyView`) và từ chối thân trả lời > 8 MB.
- `seller_code` có trong body của POS web; app lấy từ `seller_code` của từng SKU trong kết quả
  `stock/search` (thiếu thì lấy phần trước dấu `.` của mã SKU, ví dụ `CIRCA.NUL-XYZ-001` → `CIRCA`).
- `quantity_change_direction`: `INCREASE` / `DECREASE` (POS web coi giá trị khác là "không đổi");
  số lượng `base_quantity` theo đơn vị gốc.
- `type` đã thấy: `PURCHASE_ORDER` (nhận hàng PO vào Kho Inbound), `COMPLETED_PURCHASE_ORDER` (rời
  Inbound) + `COMPLETED_PUT` (lên kệ) — một cặp cùng `ref_number` PUT…; `TRANSFER_IN` /
  `COMPLETED_TRANSFER_IN`; `TRANSFER_OUT`; `SALE_ORDERED`; `TRANSFER_LOCATION_OUT` / `_IN`.
  Các bước trong nội bộ kho (`COMPLETED_*`, `TRANSFER_LOCATION_*`) cộng lại bằng 0; **tổng có dấu của
  toàn bộ lịch sử = tồn hiện tại** (4751: nhập 190 − xuất 161 = 29, khớp `on_hand_qty`).
- **Điều chỉnh số lượng và hàng thất lạc (23/12/2026):** `type` `CHANGE_QUANTITY_INCREASE` /
  `CHANGE_QUANTITY_DECREASE`, `ref_number` dạng `ADQ06883`. Chuyển hàng sang thất lạc là **hai dòng cùng
  `ref_number`, cùng lô, cùng giờ**: `DECREASE` ở `General` và `INCREASE` ở `location.code` =
  `WH-MISSING`, nên tổng có dấu của lịch sử vẫn bằng `on_hand_qty` (gồm cả hàng thất lạc). Điều chỉnh thật
  sau kiểm kê chỉ có một dòng. App (từ v1.6.1) bỏ mọi dòng ở `WH-MISSING` khỏi lịch sử; dòng còn lại ở kệ
  có dòng đối ứng (cùng chứng từ, SKU, lô, ngược chiều) thì ghi "Chuyển sang thất lạc" / "Tìm lại từ thất
  lạc". "Tìm lại" là suy từ cấu trúc, chưa thấy ca thật. Các `type` khác đã thấy mà app chưa đặt tên
  tiếng Việt: `RETURN_ORDER`, `RETURN_PURCHASE_ORDER`, `TRANSFER_IN_RETURN`; lịch sử còn có vị trí `WH-RETURN`.
- `lot_date` = `<số lô>-<ddMMyy>`: `429457-080930` ↔ `location_detail.expired_date`
  `2030-09-07T17:00:00Z` (= 08/09/2030 giờ VN); đúng với cả 6 lô của 4751. App tách HSD từ đuôi này
  (`CircaClient.splitLot`), dùng cho cả danh sách lô của tồn kho (API tồn kho không trả HSD).
- Thời gian dạng `2026-11-11T07:49:22.833965Z` (UTC, 6 chữ số phần giây).
- **Chưa kiểm chứng:** khóa `ck_u_…` có gọi được endpoint này không. POS web gọi bằng JWT phiên đăng
  nhập (`Bearer eyJ…`); token trong capture đã hết hạn khi thử (401) nên chưa gọi thật được từ JVM.
  Với token hết hạn endpoint này trả 401 không kèm `errors[].code` (tồn kho trả `invalid_token`).

### Cấu hình tem RFID (v1.4.0; từ capture trang admin `quan-ly-product-tag` 24/11/2026)

Đã gọi thật bằng khóa `ck_u_` có quyền (24/11/2026, đọc + lưu rồi trả lại, `X-Circa-App: pos` là đủ). Capture dùng JWT phiên đăng nhập, `X-Circa-App: admin`,
`X-Client-Id: 1`. Quyền: `product_rfid.view`; lưu Client cần `product_rfid.manage`, lưu Global cần
`product_rfid.master_manage` (trang admin chỉ cho Global khi `client_id` = 1).

| Việc | Endpoint | Body |
|---|---|---|
| Đọc Global | `POST /v1/product/admin/rfid-tag-types/list` | `{"product_ids":[2009922]}` (trang admin gửi 20 id một lần) |
| Đọc Client | `POST /v1/product/admin/client-rfid-tag-types/list` | như trên |
| Lưu Global | `PUT /v1/product/admin/{id}/rfid-tag-type` | `{"product_id":2009922,"type_tag":"temthuong","rfid_unit_code":"box","rfid_unit_name":"hộp"}` |
| Lưu Client | `PUT /v1/product/admin/{id}/client-rfid-tag-type` | `{"product_id":2009922,"type_tag":"temthuong","rfid_unit_id":"<id đơn vị>"}` |
| Tìm SP | `GET /v1/product?page=1&limit=20&query=order-product-id=asc,name_or_id=2009922` | `data.products[] {product_id, name, volumes, …}` |

Phản hồi list: `data.items[]`, PUT: `data` là một item sau khi lưu: `{product_id, type_tag
("temthuong" / "temgap" / ""), configured, rfid_unit_code, rfid_unit_name, rfid_config_scope ("GLOBAL" /
"CUSTOMER"), retail_units[], rfid_unit_options[]}`. Danh sách đơn vị nằm ở `rfid_unit_options` (Global)
hoặc `retail_units` (Client); mỗi đơn vị `{id, unit, convert_rate, base_unit, master_unit_code, code,
status, is_rfid_unit}`. Global gửi `rfid_unit_code` = `master_unit_code` (không có thì `code`) và
`rfid_unit_name` = `unit`; Client gửi `rfid_unit_id` = `id`. Id đơn vị của Global và Client khác nhau.

### Đồng bộ cấu hình tem Global (v1.5.0; đã gọi thật bằng khóa `ck_u_` 01/12/2026)

`POST /v1/product/admin/rfid-tag-types/list` **không có phân trang**: chỉ trả đúng các `product_ids`
được gửi (body `{}` hay `page`/`limit` → `items` rỗng). Gửi được nhiều id một lần: 1.000 id → 0,6 s,
2,4 MB JSON (105 KB gzip); 5.000 id → 2 s, 11,7 MB. App gửi **500 id / lần**. Id Circa không có thì
bị bỏ qua, không lỗi. Trang admin lấy id từ `GET /v1/product?page=&limit=` (tối đa 1.000 / trang,
~21 MB JSON / 1.000 SP, cần `X-Store-Id`) — quá nặng cho PDA.

Danh mục nhẹ để lấy id + tên: `GET /v1/product/products?limit=100[&include_total=true][&cursor=…]`
(quyền `product.view`, không cần `X-Store-Id`): `data {items[] {product_id, name, status,
master_status, base_unit_name, unit_names[], …}, next_cursor, total}`; ~48 KB JSON (8 KB gzip) / 100
SP, xếp theo `product_id` tăng dần, `limit` tối đa 100, trang cuối không có `next_cursor`. 01/12/2026:
`total` = 73.077 (731 trang; API `/v1/product` báo 73.081).

## Điểm bất thường (đã kiểm chứng 15/11/2026)

- Lọc tồn kho theo `product_id=` **bị bỏ qua** (trả về sản phẩm khác); `product_ids=` lọc đúng
  (`product_ids=14` → 0 dòng). `sku=` cũng bị bỏ qua, `sku_code=` lọc đúng. App vẫn lọc lại theo
  `product_id` khi đọc, phòng khi server bỏ qua bộ lọc.
- Mã QR không tồn tại → **HTTP 500** `{"code":"UNKNOWN","message":"Hệ thống gặp lỗi…"}`, không phân
  biệt được với lỗi server thật; app báo cả hai khả năng.
- Sản phẩm không có → `/product/{id}` trả 404 `NotFoundError`; tồn kho trả `list: []`.
- `available_qty` ở cấp SKU có thể là 0 trong khi từng lô vẫn có `available_qty` > 0 (hàng ở Kho
  Inbound). App hiển thị `on_hand_qty` là con số chính.
- **Hàng thất lạc (kiểm chứng 23/12/2026, gọi thật 4 kho):** `on_hand_qty` cấp SKU **gồm cả** hàng ở vị
  trí `WH-MISSING` ("Kho thất lạc"). Kiểm kê chuyển hàng sang thất lạc không làm `on_hand_qty` giảm, hàng
  chỉ đổi vị trí. Từ v1.6.1 / web 0.2.2 app lấy Tồn POS = `on_hand_qty` trừ tổng `on_hand_qty` của các
  `items[]` có `location_code` = `WH-MISSING` (`CircaClient.MISSING_LOCATION`, so không phân biệt hoa
  thường), và giữ số thất lạc riêng (`Stock.missing`).
  - Ở mọi SKU có hàng thất lạc của BEVERLY, FLORITA, TAM VIET (đọc cả kho): `available_qty` cấp SKU =
    `on_hand_qty` − `WH-MISSING`. Không dùng `available_qty` làm Tồn POS vì nó còn bỏ hàng ở Kho Inbound (dòng trên).
    Trong `items[]` của chính `WH-MISSING`, `available_qty` lại bằng `on_hand_qty` (không dùng được).
  - `WH-MAIN-UNPACK` ("Kho cắt liều", có ở LUMINA và TAM VIET) vẫn nằm trong `available_qty`: là hàng của
    kho, app tính bình thường.
  - Kho nào trong 4 kho đã đọc (thêm LUMINA) cũng có SKU dính, có SKU chỉ còn hàng thất lạc. Số liệu
    từng kho không ghi ở đây (repo công khai).
  - Chưa kiểm: `systemStock` của Nextwaves có gồm hàng thất lạc không; 29 kho còn lại có vị trí `WH-*`
    nào khác không.
- `stock/search` nhận `limit=500` (đã gọi 23/12/2026), nên đọc cả kho ~5.500 dòng hết 11 lần gọi. Một
  product có thể có hơn một dòng SKU; app cộng các dòng.
- `convert_rate` trong `retail_units` tính theo đơn vị gốc (`base_unit: true`), ví dụ SP 1467:
  hộp 1104, túi 24, viên 1; `is_rfid_unit` đánh dấu đơn vị dán tem (hộp). App dùng để đổi
  "3.312 viên = 3 hộp".
- `pos.v2.circa.vn/thuocsi-warehouse/qrcode?code=…` (POS web dùng để tra QR) cần cookie đăng nhập,
  khóa API không dùng được (307 → `/login`). Dùng `/v1/pos/{store}/qr/{code}` thay thế.
- Ảnh sản phẩm ở `https://cdn-gcs.thuocsi.vn/thuocsi-live/images/…` là public (PNG ~160 KB), không
  cần header.

Ví dụ (rút gọn) `GET /v1/pos/{store}/qr/1764138802830C35`:

```json
{"success":true,"data":{"product_id":1467,"product_name":"Vita c glucose mekophar (lốc/46 túi/24 viên)",
 "sku":"CIRCA.MEK-VIT-001","lot":"25055KN","vat":5,"expired_date":"23-08-2027","unit_name":"túi",
 "retail_unit_detail":{"unit":"túi","convert_rate":24,"is_rfid_unit":false},
 "image_urls":["https://cdn-gcs.thuocsi.vn/thuocsi-live/images/2024edf13ec8d84db02bd1c818f2b823", "…"]}}
```

Ví dụ (rút gọn) tồn kho SP 1467 ở kho mặc định của khóa:

```json
{"success":true,"data":{"list":[{"sku":"CIRCA.MEK-VIT-001","product_id":1467,"base_unit":"viên",
 "on_hand_qty":3312,"available_qty":0,"seller_code":"CIRCA","items":[{"location_code":"WH-INBOUND",
 "location_name":"Kho Inbound","on_hand_qty":3312,"details":[
  {"lot_date":"25074KN-181027","on_hand_qty":1104,"available_qty":1104,"doc_code":"PO000…"}, "…"]}]}],
 "total":1,"limit":50,"page":1}}
```

---

# B. API Buymed RFID QR — dự phòng

Nguồn: tài liệu nội bộ "Circa RFID QR API v1" (file HTML, do BA/SE Buymed phát hành). **File gốc
chứa token production — không commit vào repo này.** Hỏi người dùng nếu cần bản gốc.

## Host & xác thực

| | Staging | Production |
|---|---|---|
| Base URL | `https://open-apis.stg.buymed.tech` | `https://open-apis.buymed.com` |
| Header | `Authorization: Basic <token>` | `Authorization: Basic <token>` |

Token khác nhau cho từng môi trường, nằm trong tài liệu gốc. Trong app, người dùng nhập ở
Cài đặt hoặc quét QR `RFIDCFG:{...}`; app tự thêm `Basic ` nếu chuỗi dán vào chưa có scheme.

## Envelope chung

```json
{ "status": "OK|INVALID|ERROR", "message": "...", "errorCode": "...", "data": [ { ... } ] }
```

`OK` → HTTP 200, `INVALID` → 400 (thử lại vẫn lỗi), `ERROR` → 500 (thử lại có thể được).
`data` luôn là mảng 1 phần tử. Rẽ nhánh theo `status`/`errorCode`, **không** theo `message`
(tiếng Việt, có thể đổi câu chữ).

## 1. Check (chỉ đọc) — app dùng làm dự phòng khi Circa không tra được mã

`POST /api/v1/circa/rfid-qr/check`

```json
{ "qr": "thuocsi.vn/qr/1787548411337B731", "customerId": 32145 }
```

`qr` nhận: URL `https://qr.v2.circa.vn/item/<code>`, URL `https://thuocsi.vn/qr/<code>`, hoặc mã trần.
Server lấy phần sau dấu `/` cuối, **bỏ query string và fragment**, bỏ `/` ở cuối.
`customerId` bắt buộc: Circa cấu hình tem theo từng khách hàng.

Response thật (05/11/2026, production, rút gọn) — có thêm vài trường không có trong tài liệu
(`circa*`, `printUnit*`):

```json
{
  "status": "OK", "message": "Thành công.",
  "data": [{
    "sourceQrCode": "1787548411337B731",
    "productId": 1101363,
    "productName": "Kẹo giải rượu Party Smart Himalaya (H/2v)",
    "sellerCode": "TAYAU_INT", "sku": "TAYAU_INT.9DCBBCV8",
    "lot": "SG2500041", "expiredDate": "30-06-2027", "vat": 5,
    "receiptCode": "PO853982", "machineCode": "B7",
    "qrUnitRaw": "hộp", "unit": "hộp", "unitConvertRate": 2,
    "rfidUnit": "hộp", "rfidUnitConvertRate": 2,
    "rfidConfigScope": "GLOBAL",
    "rfidTagType": "temthuong",
    "circaUnits": [
      {"unitName": "viên", "convertRate": 1, "baseUnit": true,  "isRfidUnit": false},
      {"unitName": "hộp",  "convertRate": 2, "baseUnit": false, "isRfidUnit": true},
      {"unitName": "túi",  "convertRate": 1, "baseUnit": false, "isRfidUnit": false}
    ],
    "countQr": 1,
    "isNotFound": false, "isRfidUnitMissing": false, "isUnitUnmapped": false,
    "canGenerate": true, "warnings": null,
    "circaReceiptCode": "PO01967622", "circaSellerCode": "CIRCA", "circaSku": "CIRCA.9DCBBCV8",
    "circaUnitCode": "I7p1JuMa", "circaUnitName": "hộp",
    "printUnit": "hộp", "printUnitConvertRate": 2
  }]
}
```

App chỉ đọc: `productId`, `productName`, `rfidTagType`, `rfidUnit`, `machineCode`, `isNotFound`
(xem `ApiClient.parse`).

Ý nghĩa quan trọng:
- `rfidTagType`: `temthuong` | `temgap`. Khi Circa không có cấu hình (`isNotFound: true`) server
  trả mặc định `temgap`.
- `countQr = round(unitConvertRate / rfidUnitConvertRate)`, kẹp trong 1…1000 — số tem cần dán.
- Khi có cảnh báo: vẫn 200/`OK` nhưng envelope có `errorCode` = cảnh báo nặng nhất; danh sách đầy đủ
  ở `data[0].warnings` (`MISSING_MACHINE_CODE`, `CIRCA_PRODUCT_NOT_FOUND`, `MISSING_RFID_UNIT`,
  `QR_UNIT_NOT_MAPPED`, `INVALID_UNIT_CONVERT_RATE`, `INVALID_RFID_CONVERT_RATE`,
  `COUNT_QR_FALLBACK`, `QR_UNIT_SMALLER_THAN_RFID_UNIT`, `MISSING_RECEIPT_CODE`).

Theo người dùng, gọi API này **chậm và tốn hạ tầng** — lý do app tồn tại. Thời gian server đo được
trong ví dụ: ~204 ms (`X-Execution-Time`), chưa tính mạng kho.

## 2. Generate (GHI — app KHÔNG dùng)

`POST /api/v1/circa/rfid-qr` — cùng body, cần user token, **không idempotent**: mỗi lần gọi sinh
mã QR con mới (`qrCodes`, `qrCircaUrls`). Không gọi endpoint này từ app trừ khi người dùng yêu cầu rõ.
Ví dụ trong tài liệu cho thấy các mã sinh cùng một lần có chung tiền tố timestamp + máy in:
`1757563200000MC011`, `…MC012`, `…MC013` — cơ sở cho tính năng "suy ra theo lô in".

## Mã lỗi (envelope `errorCode`)

| errorCode | HTTP | Ý nghĩa |
|---|---|---|
| MISSING_QR_CODE | 400 | `qr` rỗng |
| INVALID_QR_CODE | 400 | mã không tồn tại / đã vô hiệu |
| MISSING_QR_UNIT | 400 | mã cha không có đơn vị |
| MISSING_QR_PRODUCT | 400 | mã cha không có product id |
| MISSING_PRODUCT_INFO | 400 | thiếu/0 `customerId` |
| QUANTITY_LIMITED | 400 | cần > 1000 mã |
| MISSING_MACHINE_CODE | 400 | (generate) mã cha thiếu máy in |
| CIRCA_RFID_INFO_FAILED | 500 | Circa lỗi — thử lại |
| GENERATE_QR_CODE_FAILED | 500 | (generate) dịch vụ QR từ chối |
| GENERATE_QR_CODE_NOT_ENOUGH | 500 | (generate) sinh thiếu mã |

App tự thêm các mã nội bộ: `NETWORK` (không kết nối được), `BAD_RESPONSE` (JSON lỗi),
`HTTP_<code>` (body rỗng), `NO_PRODUCT` (OK nhưng thiếu `productId`).

---

# C. Nextwaves Public API (`api-circa.nextwaves.app`) — "Tồn NW" từ v1.2.0

Nguồn: brief nội bộ "Tồn Nextwaves theo thẻ EPC" (16/11/2026, kèm code mẫu Node). Brief viết cho
một backend giữ khóa; app này không có backend nên **gọi thẳng từ PDA** (người dùng chọn 17/11/2026).
Khóa riêng cho APK, **nhúng lúc build** từ `BuiltinKeys.java` (gitignored, không commit; APK có khóa
không đưa lên GitHub); QR cài đặt / màn Cài đặt có thể đè bằng khóa khác.

## Xác thực

`Authorization: Bearer nwc_pk_…:nwc_sk_…` — mỗi tenant một khóa. Base URL cố định trong app
(`NextwavesClient.BASE_URL` = `https://api-circa.nextwaves.app/api/v1/public`); QR cài đặt chỉ đổi
được khóa / kho, không đổi được nơi nhận khóa. Khóa sai → HTTP 401.

## Kho

Kho NW là UUID riêng, không có trong dữ liệu Circa. Từ v1.4.0 app tìm theo thứ tự: bảng có sẵn
`NextwavesClient.WAREHOUSES` theo **mã POS** Circa (25 kho, ví dụ `POS0012` → Lumina
`3f7bd541-7370-4ce0-9048-231cf061e91a`, `POS0068` → Florita `eb5e2b4f-6f92-413b-90ef-6be1730b94c0`) →
bảng theo **tên kho** (trùng cả tên, bỏ dấu) → hỏi NW rồi khớp tên → UUID nhập tay trong Cài đặt
(`nw_warehouse_id`) / QR cài đặt (`nwWarehouseId`).

`GET /warehouses` (khóa public gọi được, đã thử 24/11/2026): mảng trần
`[{id, name, code, locationType, closedAt, buymedCustomerId, …}]`. `name` trùng tên kho Circa
("CIRCA TAM VIET"); `code` là mã khách Buymed (`408426`), **không phải** mã POS, riêng Florita là
`POS0068`. Có một dòng `locationType: "transit"` ("In transit") — app bỏ dòng này và kho có `closedAt`.

## Đếm số thẻ EPC còn tồn (NW không có endpoint public trả thẳng con số này)

| Bước | Endpoint (GET) | App đọc |
|---|---|---|
| 1. Circa id → sản phẩm NW | `/products/by-external/{circaProductId}` (số trần `1467`; `CIRCA-1467` trả 404) | `id` (UUID), `productIdentifier`, `title`, `baseUnitOfMeasure`. 404 = sản phẩm chưa có trên NW |
| 2. Tổng theo số lượng | `/stock/summary?productId={uuid}&warehouseId={wh}` | `rfidStock` (tổng **đơn vị cơ sở** trên các thẻ, không phải số thẻ), `systemStock`, `untaggedStock` |
| 3. Sổ kho | `/stock/ledger?productId=&warehouseId=&limit=1000&afterLedgerNumber=N` | `{data:[{warehouseId, quantity, epcs[]}], nextAfter}`; lặp với `afterLedgerNumber=nextAfter` đến khi `data` rỗng |
| 4. Từng thẻ (chỉ khi 3 lệch 2) | `/integrations/circa/epcs/{epc}` | `status == "active"` và `warehouseId == wh` → còn tồn, `baseQuantity` |

Thuật toán bước 3 (`NextwavesClient.parseLedgerPage` + `Ledger`): mỗi dòng của đúng kho chia đều
`quantity` (dương nhập, âm xuất/bán) cho các EPC trong dòng; làm tròn 3 chữ số; EPC có số dư > 0 là
còn tồn. `epcCount` = số EPC đó, `epcQuantity` = tổng số dư. Thẻ bán lẻ một phần vẫn là 1 thẻ.
Lệch `rfidStock` quá 0,01 → bước 4 (4 luồng song song; bỏ qua nếu sổ kho có hơn 200 EPC, khi đó
app ghi "(chưa khớp NW)").

Điểm bất thường (theo brief, đã được người viết brief kiểm tra):
- Thiếu `afterLedgerNumber` → trả 200 dòng **mới nhất** dạng mảng trần; `offset/page/from/sort/
  actionType` bị bỏ qua; `limit` tối đa 1000.
- `/tags?productId=…` bỏ qua bộ lọc; `/stock/rfid/…`, `/stock/epc-breakdown/…` chỉ nhận token người
  dùng, không nhận khóa public.
- Gọi dồn → 429; app thử lại sau 1 s, 2 s, 3 s… tối đa 6 lần. Timeout mỗi call: kết nối 8 s, đọc 20 s.

Danh sách thẻ (v1.4.0, nút DS THẺ trong popup): chính các EPC có số dư > 0 ở bước 3 kèm số dư, hoặc
các thẻ `active` của bước 4 kèm `baseQuantity`. Phản hồi bước 4 đầy đủ (24/11/2026): `{epc, found,
status, unitUid, productId, sku, circaProductId, unit, unitConversionId, unitRatio, baseUnit,
baseQuantity, packed, lot, expiry, warehouseId}`; ở mẫu thử `unitUid` trùng `epc`, `lot`/`expiry` null.
Dòng sổ kho còn có `ledgerNumber, actionType, actionReference, reason, occurredAt` (chưa dùng).

## Parent QR của một tem (v1.5.0; đã gọi thật 01/12/2026)

Tài liệu đầy đủ của NW: `https://api-circa.nextwaves.app/api/public-docs` (OpenAPI ở
`/api/public-docs-json`, ~230 operation; app chỉ dùng các GET ghi trong file này).

`GET /printing/labels/generations/{code}` — `code` là mã trần hoặc cả URL (mã hóa URL), của tem con,
của QR cha, hoặc chính EPC:

```json
{"code":"1794363702000C11","source":"tags","parentQr":"1792663313190C187","state":"tagged",
 "expectedCount":12,"mintedCount":12,"summary":{"total":12,"mapped":12,"unmapped":0},
 "children":[{"unitUid":"1794363702000C11","mapped":true,"epc":"E280691500005029AFE121CF",
              "tagStatus":"active","productId":"<uuid NW>","warehouseId":"<uuid kho NW>"}, …]}
```

- `parentQr` = mã QR gốc mà cả lần in được tạo ra từ đó; UID là mối nối duy nhất giữa lần in và thẻ.
- Tem con: phần tử `children` có `unitUid` (hoặc `epc`) trùng mã quét cho biết EPC đang gắn; `mapped`
  false / `epc` null = tem đã in nhưng chưa nhập kho.
- Tem RFID in sẵn (QR chính là EPC 24 ký tự hex, ví dụ `B51A217125B970000000266B`): `unitUid` = `epc`,
  `parentQr` là mã QR Buymed dùng lúc ghi nhận (`1796096258159B924`).
- 404 `CIRCA_LABEL_GENERATION_NOT_FOUND`: NW không có lần in nào cho mã (cả mã bịa lẫn mã thuocsi chưa
  dán tem RFID). App hiện "chưa có trên Nextwaves".
- Không dùng: `/integrations/circa/scan/qr?code=` trả 400 `CIRCA_QR_INVALID` với mọi mã đã thử;
  `/tags/{epc}/uid` và `/integrations/circa/epcs/{epc}` chỉ đổi EPC ↔ UID, không có QR cha;
  `/printing/labels/resolve?code=` trả sản phẩm của tem nhưng `originalQr` chỉ lặp lại mã quét.

Hai API ghi nhận tem của Buymed (`POST /api/v1/circa/rfid-qr/check` với `isStrictUnit`, và `POST
/api/v1/circa/rfid-epc/mapping` gửi `parentQrCode` + N EPC) là nơi tạo ra quan hệ này; app **không**
gọi API mapping (ghi dữ liệu).

Hiển thị: "Tồn NW: 31 thẻ · 93 cái" (đơn vị = `baseUnitOfMeasure`). Cache 60 s theo (kho NW, sản
phẩm) như Tồn POS; sản phẩm 404 thì 10 phút sau mới hỏi lại; LÀM MỚI bỏ qua cache.

Bảng test của brief (số liệu 16/11/2026 ~23:50, thay đổi theo thời gian; điều cần đạt là
`epcQuantity == rfidStock`): 1467 Florita 1 thẻ/1.104 viên · 1467 Lumina 0 · 1890 Florita 10/10 ·
10871 Lumina 31/93 cái · 2013079 Lumina 146/1.460 · 1066747 Lumina 80/800 · 93933 Lumina 150/150 que ·
999999999 → không có trên NW.

---

# D. File công khai app tự đọc lại (v1.6.0), không kèm khóa nào

Hai file tĩnh, GET qua https, app đọc bằng `PublicFile.get` (không gửi `Authorization`, không cookie).
Lịch chung: 24 giờ sau lần đọc tốt, 1 giờ sau lần đọc lỗi; màn quét hỏi lịch mỗi 10 phút.

| File | Ở đâu | Ai đọc |
|---|---|---|
| Danh sách không dán tem | `https://kai-d13.github.io/PDA_RFID/data/no-rfid.json` (GitHub Pages, từ `web/data/`) | PDA (`NoTagStore`), bản web (`web/js/notag.js`, đường dẫn tương đối `data/no-rfid.json`) |
| Phiên bản app PDA | `version.json` trong thư mục trang tải trên Cloud Storage; địa chỉ chỉ có trong `BuiltinKeys.UPDATE_URL` (gitignored) | PDA (`UpdateChecker`) |

```json
{"rev": 1, "updated": "2026-12-15", "count": 55, "ids": [5984, 10729]}
```

- `rev` 1..2147483647 tăng mỗi lần đổi; `updated` dạng `yyyy-MM-dd`; `count` = số phần tử của `ids`; `ids`
  là product ID 1..9999999999, không trùng, số nguyên viết không có phần thập phân hay số mũ. Sai một
  điều là cả file bị loại (giữ bản đang có). Trường lạ được bỏ qua. Tối đa 2 MB.
- PDA dùng bản `rev` lớn hơn giữa bản đóng gói trong APK và bản đã tải (bằng nhau thì bản đã tải). Bản
  web luôn dùng bản trên trang khi đọc được; bản đọc được gần nhất giữ trong `localStorage` cho lúc lỗi.

```json
{"versionCode": 10, "versionName": "1.6.0", "apk": "rfid-tem-check-1.6.0-10.apk",
 "sha256": "<64 hex>", "size": 1960350, "published": "2026-12-15", "notes": ["..."]}
```

- App chỉ dùng `versionCode` (số nguyên ≥ 1) và `versionName` (chữ, số, `.`, `-`, `_`, tối đa 30 ký tự);
  còn lại cho trang tải và cho người đọc. Trang tải là `index.html` cùng thư mục; APK tên theo phiên bản.
- Cache-Control: `index.html` và `version.json` là `no-cache, max-age=0`; APK `public, max-age=3600`.
