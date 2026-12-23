# Changelog bản web (điện thoại)

Mỗi thay đổi người dùng thấy được ghi vào đây, bản mới ở trên.

## Đã phát hành

### web 0.2.2: Tồn POS không tính hàng thất lạc (23/12/2026, lên GitHub Pages cùng ngày)

- **Tồn POS không còn tính hàng thất lạc.** Trước đây hàng đã chuyển sang "Kho thất lạc" trên Circa vẫn
  được cộng vào Tồn POS. Giờ Tồn POS là số thật còn trong kho, hàng thất lạc ghi riêng bên cạnh, ví dụ
  "Tồn POS: 100 viên · thất lạc 25 viên".
- Danh sách "Theo lô" không còn hiện lô đã thất lạc.
- Lịch sử tồn kho: lần chuyển hàng sang thất lạc hiện thành một dòng xuất "Chuyển sang thất lạc" (trước là
  hai dòng tiếng Anh, tính vào cả nhập lẫn xuất). Điều chỉnh sau kiểm kê hiện là "Điều chỉnh tăng" /
  "Điều chỉnh giảm".

### web 0.2.1: khung ngắm khớp vùng đọc trên iPhone (16/12/2026, lên GitHub Pages 23/12/2026 cùng web 0.2.2)

- Sửa lỗi không quét được trên iPhone: hình camera hiện thành dải dọc hẹp giữa ô vuông, khung ngắm trắng
  rộng hơn nhiều so với vùng máy thật sự đọc, nên mã nằm trong khung mà vẫn không ra kết quả. Giờ hình
  camera luôn lấp đầy ô vuông và khung ngắm đúng bằng vùng đọc.
- Mặc định quét ở 1x (trước là 2x trên máy cho phóng to). Nút 1x / 2x vẫn còn và nhớ lựa chọn; máy nào đã
  bấm chọn 2x thì giữ 2x.

### web 0.2.0: sản phẩm không dán tem (15/12/2026, lên GitHub Pages cùng ngày)

- Quét sản phẩm thuộc danh sách không dán tem RFID: hiện thẻ tím **KHÔNG DÁN TEM**, 3 tiếng bíp ngắn và
  rung, không còn hiện tem thường / tem gập. Lịch sử ghi "KHÔNG DÁN", bộ đếm có thêm mục "Không dán".
- Popup ghi "Loại tem: Không dán tem" và ngày cập nhật của danh sách. Tồn kho, Tồn NW, Parent QR như cũ.
- Danh sách tự cập nhật: trang đọc lại mỗi lần mở và mỗi giờ khi đang mở. Cài đặt có dòng "DS không dán
  tem" cho biết số sản phẩm và ngày cập nhật.
- Màn sửa cấu hình tem nhắc khi sản phẩm thuộc danh sách này.

### web 0.1.0: app đầy đủ (05/12/2026, lên GitHub Pages cùng ngày)

- Mở link cài đặt do quản lý gửi là dùng được: trang lưu khóa vào máy, báo "Đã cài đặt xong", bấm BẮT ĐẦU
  QUÉT. Những lần sau chỉ cần mở trang. Cũng quét được QR cài đặt của app PDA.
- Chọn kho Circa (tìm theo tên hoặc mã POS, không cần gõ dấu), đổi kho bằng cách chạm dòng "Kho".
- Camera tự bật khi mở trang và khi quay lại trang. Đưa mã QR vào khung ngắm: hiện thẻ màu TEM THƯỜNG /
  TEM GẬP, đơn vị dán tem, 1 bíp (tem thường) hoặc 2 bíp (tem gập), tiếng lỗi và rung khi không có loại tem.
- Dưới thẻ: tên sản phẩm, ID, mã QR, Parent QR, lô, hạn dùng, SKU, Tồn POS, Tồn NW (số thẻ RFID trên
  Nextwaves).
- Lịch sử quét trong phiên, bộ đếm Thường / Gập / Khác, nút XÓA LỊCH SỬ.
- TÌM ID: nhập product ID để tra khi không có mã để quét; hiện thêm danh sách tồn theo lô.
- Chạm thẻ, khung sản phẩm hoặc một dòng lịch sử: popup chi tiết như trên PDA (ảnh, quy cách, UID / EPC,
  lần in của Parent QR, nguồn cấu hình tem, tồn theo vị trí và lô, danh sách thẻ EPC, LÀM MỚI).
- LỊCH SỬ TỒN KHO: nhập, xuất, tồn đầu kỳ và từng giao dịch trong 30 ngày.
- Nút ⚙: xem máy đang giữ khóa nào (chỉ phần đầu), kho, đổi kho, mở trang thử camera, xóa cài đặt trên máy.
- Máy cho phép thì camera phóng sẵn 2x, có nút 1x / 2x trên khung camera. Dòng nhắc "Giữ máy cách tem
  khoảng 20 cm" luôn hiện.
- Khác app PDA: khi không hỏi được Circa về loại tem, trang báo "CHƯA LẤY ĐƯỢC LOẠI TEM, quét lại" chứ
  không đoán theo bảng cũ.
- Sửa cấu hình tem trong master data (nút SỬA TEM, hoặc SỬA CẤU HÌNH TEM trong popup): chọn loại tem và đơn
  vị dán tem của sản phẩm vừa quét, hoặc tìm sản phẩm theo ID / tên; phạm vi CLIENT hoặc GLOBAL (lưu Global
  có bước xác nhận). Lưu xong, lần quét sau hiện ngay cấu hình mới.
- Màn hình không tự tắt khi đang quét (máy có hỗ trợ).
- Mạng chậm mà đã quét mã mới: kết quả của mã cũ chỉ vào lịch sử, thẻ kết quả luôn là của mã quét sau cùng.
- Đang mở popup, màn cài đặt hoặc ô TÌM ID thì camera không nhận mã mới.
- Màn chọn kho luôn có nút quay lại và nút CÀI ĐẶT. Trình duyệt chặn lưu dữ liệu: app báo rõ và vẫn chạy
  tới khi đóng trang.
- Trang thử camera: không hiện nội dung QR cài đặt; nút gửi khung hình ẩn trên trang đã phát hành.

### Đợt 0: trang thử camera (05/12/2026)

- Trang `camera-test.html`: mở trang là camera tự bật, đưa mã QR vào khung ngắm là hiện mã và kêu 1 bíp
  (tiếng cần một lần chạm màn hình sau khi mở).
- Đọc được mã QR nhỏ trên tem RFID: camera lấy hình độ nét 1080 (trước là 720), khung ngắm thu còn 60%,
  bật chế độ đọc kỹ. Có nút đổi độ nét 720 / 1080 / 4K và nút phóng 2x (nếu máy cho phép) để so trên máy thật.
- iPhone bật Chế độ Phong tỏa: trang báo rõ lý do không đọc được mã và cách xử lý.
- Chỉ đọc mã nằm trong khung ngắm. Giữ nguyên một mã trong khung thì chỉ tính một lần; đưa ra ngoài 2 giây
  rồi đưa lại thì tính lần nữa.
- Hiện các số đo để đánh giá trên máy thật: hình camera thực nhận, cỡ mã trong khung, thời gian tải bộ
  đọc mã, thời gian mở camera, khoảng cách giữa hai lần đọc, thời gian đọc mỗi khung, số khung mỗi giây,
  quyền camera, trạng thái âm thanh, số lần đã mở trang.
- Nút GỬI KHUNG HÌNH ĐỂ KIỂM TRA: gửi đúng phần hình trong khung ngắm về máy build khi gặp tem không đọc
  được (chỉ chạy với máy chủ thử, chỉ gửi khi bấm).
- Ba nút thử tiếng: 1 BÍP, 2 BÍP, TIẾNG LỖI.
- Rời trang (đổi app, khóa máy) thì camera tự tắt; quay lại bấm BẬT CAMERA để quét tiếp.
