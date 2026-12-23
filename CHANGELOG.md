# Nhật ký thay đổi: app PDA (RFID Tem Check)

Mỗi bản một mục `## <versionName> (ngày)`. Các dòng `- ` của bản đang đăng được
`tools/publish_apk.mjs` đưa lên trang tải (mục "Bản này có gì mới"), nên viết cho người dùng ở kho
đọc: ngắn, nói việc họ thấy trên máy. Chi tiết kỹ thuật ở `docs/HANDOFF.md`. Bản web có nhật ký
riêng: `web/CHANGELOG.md`.

## 1.6.1 (23/12/2026)

- **Tồn POS không còn tính hàng thất lạc.** Trước đây hàng đã chuyển sang "Kho thất lạc" trên Circa vẫn
  được cộng vào Tồn POS. Giờ Tồn POS là số thật còn trong kho, hàng thất lạc ghi riêng bên cạnh, ví dụ
  "Tồn POS: 100 viên · thất lạc 25 viên".
- Danh sách **Theo lô** không còn hiện lô đã thất lạc.
- Lịch sử tồn kho: lần chuyển hàng sang thất lạc hiện thành một dòng xuất "Chuyển sang thất lạc" (trước là
  hai dòng tiếng Anh, tính vào cả nhập lẫn xuất). Điều chỉnh sau kiểm kê hiện là "Điều chỉnh tăng" /
  "Điều chỉnh giảm".

## 1.6.0 (15/12/2026)

- Sản phẩm thuộc danh sách không dán tem RFID: quét ra **KHÔNG DÁN TEM** (thẻ màu tím, 3 tiếng bíp
  và rung), không còn hiện tem thường / tem gập.
- Danh sách không dán tem tự cập nhật mỗi 24 giờ khi có mạng; xem và tải lại ngay ở Cài đặt.
- Bộ đếm có thêm mục **Không dán**.
- App tự báo khi có bản mới: hiện dòng **Có bản mới** trên màn quét, bấm vào để mở trang tải.
- Cập nhật app bằng cách quét mã QR của trang tải, không cần cắm cáp.

## 1.5.0 (01/12/2026)

- Loại tem tự đồng bộ từ Circa (Global) mỗi 24 giờ.
- Hiện Parent QR của mã vừa quét.

## 1.4.0 (24/11/2026)

- Kho Nextwaves tự nối theo kho POS đã chọn.
- Loại tem lấy từ cấu hình của Circa; thêm màn Quản lý tem RFID.

## 1.3.0 (22/11/2026)

- Tìm theo product ID (nút TÌM ID).
- Lịch sử tồn kho của sản phẩm.

## 1.2.1 (17/11/2026)

- Tên sản phẩm không còn bị cắt.

## 1.2.0 (17/11/2026)

- Giao diện gọn hơn; thêm Tồn POS và Tồn NW (số thẻ EPC trên Nextwaves).

## 1.1.1 (16/11/2026)

- Lịch sử cuộn được trên màn nhỏ; popup tự làm mới tồn kho cũ.

## 1.1.0 (15/11/2026)

- Circa POS: chọn kho, tra mã QR, tồn kho; popup chi tiết có ảnh sản phẩm.

## 1.0.1 (08/11/2026)

- Báo lỗi mạng dễ hiểu hơn, nhãn MẤT MẠNG.

## 1.0.0 (08/11/2026)

- Bản đầu: quét mã QR, hiện loại tem RFID cần dán (tem thường / tem gập).
