# Báo cáo Đánh giá Sản phẩm & UX — Hust Power (`https://hustpower.id.vn`)

> [!NOTE]
> **Bối cảnh kiểm thử (20/12/2026 — Góc nhìn người dùng cuối, không đọc code):**
> - **Môi trường:** Web live `https://hustpower.id.vn` — kiểm tra đầy đủ **Chế độ Khách** (Desktop `1280×800` & Mobile `390×844`), **Chế độ Sinh viên (`20232127` — Trương Duy Huy)** và **Chế độ Quầy trực (`staff_d9` — `D9-T1`)**.
> - **Góc nhìn đánh giá:** Độ đầy đủ 6 chức năng lõi MVP, khả năng tự hiểu không cần giải thích, chuẩn bị cho **Thuyết trình cuối kỳ (Thứ 4, 23/12)**, và đặc biệt là **gánh nặng ra quyết định (Decision Fatigue — hiệu ứng "mua bánh mì")**.
> - **Dữ liệu sau kiểm thử:** Toàn bộ lượt thử (`PL-0014` đã hủy; `PL-0015` → lượt mượn `#8` pin `PL-D9-T1-03` đã trả sạch) đều được khôi phục nguyên trạng về **`D9-T1: 4/10 pin 100W`**, **`5/8 dây nối dài`**.

![Màn hình chính /map của Hust Power ghi nhận các điểm gây rối mắt và lặp thông tin](./images/hustpower_map_audit.png)

---

## 1. Tóm tắt Đánh giá Tổng thể (6 Chức năng lõi)

| # | Chức năng lõi MVP | Trạng thái hiện tại | Nhận xét dưới góc nhìn người dùng |
| :-: | --- | --- | --- |
| **1** | Sơ đồ 4 tòa (`D9, TC, D4, TQB`) + chú giải màu | **Hoạt động tốt** | Vào thẳng không bị chặn login. Tìm phòng `D9-501`, `TC-204` mượt. Tuy nhiên bản đồ khuôn viên quá nhiều tòa chỉ-xem (`C1, C2, C7, B1...`), tòa `TC` bị tụt dưới mép cuộn. |
| **2** | Lọc tòa, tự nhận ca học, lọc nhóm `≥2–3` lỗ | **Hoạt động nhưng quá rối** | Các bộ lọc hoạt động, nhưng dàn quá nhiều ô cùng lúc; chọn tòa trong dropdown `Tòa nhà` **không tự nhảy vào tòa đó**. |
| **3** | 1 chạm `Rời chỗ` + Auto-reset + `Báo cáo thực tế` | **Bị khóa ngoài giờ / Nút bị giấu** | Ngoài khung `06:45–21:30` nút `Nhận chỗ` bị khóa cứng (kể cả khi chọn xem `Ca 1`). Nút `Báo cáo tình trạng bàn` bị gập gọn ở tận đáy drawer, mở ra thì nút `Gửi` bị khuất màn hình. |
| **4** | Tồn kho pin `100W` + giữ `5 phút` + gợi ý quầy gần nhất khi `0/N` | **Tốt, nhưng còn lỗi đồng bộ & dư ô chọn** | Quầy `TQB-T4` (`0/10`) đã khóa nút chuẩn và hiện gợi ý `TQB-T3 (7 pin 100W)`. Cảnh báo `180W` rõ. **Gặp lỗi bug đồng bộ P0 khi tạo/hủy giữ pin** và modal đặt giữ bị lặp 2 bộ chọn thời lượng. |
| **5** | Quét QR thẻ SV mượn/trả trong `10 giây` | **Đạt tốc độ `≤10 giây`; `/staff` còn rối** | Phía SV tạo `PL-0015` + mã QR nhanh; phía `staff_d9` giao pin trong **2 cú click** (tạo lượt `#8`, pin `PL-D9-T1-03`) và trả pin trong **1 cú click** (tự chuyển pin về `Đang sạc · 20%`). Tuy nhiên giao diện `/staff` quá dày nút (30 nút kho pin, tự điền nhầm `#8` vừa giao sang ô Trả pin, thiếu tổng tồn kho). |
| **6** | Đếm ngược `2 giờ` + nhắc trả + gia hạn `30–60p` | **Đếm ngược ổn; Gia hạn bị khóa cứng** | Đồng hồ đếm ngược 2 giờ chạy đồng bộ cả trên `/map` lẫn `/lending`, nhưng **cả 2 nút `Gia hạn +30 phút` và `+60 phút` đều bị khóa cứng khi còn `> 5 phút`** (mâu thuẫn với mốc nhắc trả trước 10 phút & không thể bấm demo trực tiếp), thiếu giờ hạn trả cụ thể (`05:12`), thiếu mã lượt mượn (`#8`) và chưa có UI nhắc trả `10/15 phút`. |

---

## 2. Đối chiếu Tài liệu MVP (PSF & Cảm xúc) ↔ Sản phẩm Thực tế

### 2.1. Mức độ giải quyết 3 Cảm xúc tiêu cực cốt lõi (`プロブレムインタビューサマリ`, `n = 18`)

| Cảm xúc tiêu cực (PI, `n = 18`) | Đánh giá giải pháp ở SI#2 | Thực tế khi dùng app live `hustpower.id.vn` |
| --- | --- | --- |
| **Ức chế, bực bội vì đứt mạch học tập** (`44.4%` = 8/18) | Rất tích cực (tự thao tác `100%`, kỳ vọng Phase 2 `83.9%`) | **Vô tình tạo ra ức chế mới:** Mất 4–5 bước qua bản đồ khuôn viên; trên mobile bộ lọc đẩy sơ đồ tụt dưới màn hình; chớp lỗi đỏ giả khi giữ pin; banner/tồn kho đóng băng sau khi bấm `Hủy giữ chỗ`; nút `Quên mật khẩu?` hỏng. |
| **Ngại ngùng, áy náy khi xin cắm nhờ** (`22.2%` = 4/18 — Thách thức ②) | Giải tỏa `83.3%` (`83.3%` chấm `≥80%`) | **Giải quyết rất tốt** nhờ sơ đồ 4 tòa, chú giải 4 màu, lọc nhóm `≥2–3` lỗ. Rủi ro duy nhất: nút `Báo cáo thực tế` bị giấu + vướng đăng nhập dễ làm dữ liệu lệch giữa ca, kéo người dùng quay lại cảm giác ngại/ức chế. |
| **Hoang mang, lo trễ hạn / mất dữ liệu** (`16.7%` = 3/18 — Thách thức ①) | Giải tỏa `81.7%` (`77.8%` chấm `≥80%`) | **Giải quyết tốt** nhờ tồn kho 5 quầy, khóa `0/10` + gợi ý `TQB-T3`, cảnh báo `180W`. Tuy nhiên modal giữ pin còn thừa ô nhập (`Mức pin %`, lặp 2 bộ chọn thời lượng) + lỗi chớp đỏ giả làm giảm cảm giác an tâm lúc khẩn cấp. |

### 2.2. Kiểm kê các tính năng DƯ THỪA (Không có căn cứ trong `MVP資料_水1_名前なし`)

| Tính năng thừa đang có | Căn cứ phỏng vấn (`n = 18`) | Rủi ro khi Bảo vệ cuối kỳ (Buổi 15) | Khuyến nghị sát ngày bảo vệ |
| --- | :-: | --- | --- |
| **`Trợ lý AI`** (nút header + icon robot nổi) | `0/18` yêu cầu | Bị thầy chất vấn tính logic PSF; có thể tốn quota hoặc lỗi khi lớp bấm thử | **Ẩn trên UI** (không cần xóa code backend), không đưa vào demo |
| **`Camera phát hiện`** (chú giải + vision) | `0/18` yêu cầu | Bị bắt bẻ tính khả thi & mâu thuẫn với cơ chế cộng đồng tự cập nhật | **Bỏ khỏi chú giải chính**, không đưa vào demo |
| **`Mô hình 3D` + 10 tòa chỉ-xem (`C1, C2, C7, B1...`) + banner WebGL** | `0/18` yêu cầu 3D | Tải nặng trên 4G; đẩy tòa `TC` khỏi màn hình; banner WebGL gây hoang mang | Mặc định 2D, ẩn banner WebGL; chỉ hiển thị 4 tòa hoạt động |
| **`Auth` cồng kềnh** (`Đăng ký`, `Quên mật khẩu?` [hỏng], `Xác thực Email`, `Upload Avatar`) | `22.2%` ngại đăng nhập lại; `44.4%` ngại bấm `Rời chỗ` nếu vướng login | Lớp bấm trúng `Quên mật khẩu?` hỏng; tốn thời gian trong 3 phút trải nghiệm | **Ẩn `Quên mật khẩu?`**, thêm nút/tài khoản demo nhanh |
| **`Chế độ tối (Dark mode)`** | Chỉ `1/18` (`5.6%`) nhắc thoáng | Thêm lựa chọn thừa; rủi ro sai tương phản 4 màu trên máy chiếu | **Gỡ nút chuyển**, giữ duy nhất Light mode sắc nét |
| **Cổng `Admin`** | Không liên quan nỗi đau SV | Dễ kéo dài/lệch mạch câu chuyện (Slide 7 `最終発表の事前案内` dặn bỏ qua) | **Tuyệt đối không giới thiệu / không share** trong buổi 15 |

---

## 3. Phân tích "Hiệu ứng Mua Bánh Mì" (Decision Fatigue / Quá tải Lựa chọn)

> [!IMPORTANT]
> Khi sinh viên đang cuống vì laptop còn 10–15% pin, **mỗi câu hỏi phụ hoặc nút bấm thừa ép họ phải dừng lại suy nghĩ sẽ làm giảm hứng thú và tăng nguy cơ đóng web**.

### Hành trình A: Tìm 1 bàn có ổ cắm trống (`/map`) — **Đang bị "hỏi quá nhiều"**
* **Số thành phần đập vào mắt cùng lúc trên màn hình đầu:** Hơn **40 yếu tố** (4 ô trạng thái ca học lặp lại + 6 ô lọc/tìm kiếm + 14 tòa trong bản đồ dù 10 tòa không dùng được + thanh 2D/3D/Zoom + banner WebGL + 6 mục chú giải + 2 nút Trợ lý AI).
* **Số thao tác để tới được 1 bàn (`D9-501 · A1`):**
  * Đi theo bản đồ: **5 bước** (`Cuộn xuống tìm D9` → `Click D9` → `Chọn Tầng 5` → `Chọn D9-501` → `Chọn bàn A1`).
  * Vào tới bàn `A1`, người dùng lại phải đối mặt thêm **8+ khối chữ/lựa chọn**, trong đó có cả dropdown bắt chọn `Số cổng cần dùng (1 hoặc 2)` dù sinh viên đi học 1 mình mặc định chỉ cần 1 cổng!
* **Trên điện thoại (`390×844`):** Toàn bộ khối ca học + bộ lọc + thanh 2D/3D + banner WebGL chiếm trọn màn hình đầu, **đẩy toàn bộ sơ đồ bàn tụt hẳn xuống dưới mép màn hình** — người dùng buộc phải cuộn mới thấy bàn `A1`.

### Hành trình B: Đặt giữ khẩn cấp pin 100W (`/lending`) — **Trang ngoài rất gọn, nhưng Modal đặt giữ lại bị "hỏi thừa"**
* **Điểm cộng lớn:** Trang `/lending` ngoài cực kỳ thoáng — chỉ có **5 thẻ quầy** + **1 bảng thông số cáp & cảnh báo `180W`**. Nhìn phát hiểu ngay.
* **Điểm trừ trong Modal `Đặt giữ pin 100W tại quầy D9-T1`:** Thay vì bấm 1 phát giữ luôn trong 2 giây, modal lại bày ra **5 ô nhập/chọn**:
  1. Ô nhập tay `Mức pin laptop hiện tại (%)` *(sinh viên đang vội không cần gõ con số này)*.
  2. **4 nút chọn thời lượng** (`30 phút`, `1 giờ`, `90 phút`, `2 giờ`).
  3. **Thêm 1 dropdown thời lượng trùng hệt 4 lựa chọn trên** ngay bên dưới!
  4. Checkbox `Kèm theo 1 dây nối dài 3 ổ cắm`.
  5. Nút `Giữ pin 5 phút (Quick Hold)` + nút `Hủy` bị rơi lẻ loi xuống dòng riêng.

---

## 4. Danh sách Lỗi & Điểm Cần Sửa (Phân loại Ưu tiên cho Team Dev)

### 🔴 P0 — Lỗi chức năng & đồng bộ trạng thái (BẮT BUỘC SỬA TRƯỚC THỨ 4)

1. **Lỗi UI bị "đóng băng" sau khi bấm `Hủy giữ chỗ` trên `/lending`:**
   * **Hiện tượng thực tế:** Sau khi tạo phiếu `PL-0014` (`D9-T1` giảm từ `4/10` → `3/10`) rồi bấm `Hủy giữ chỗ`, thẻ phiếu giữ trên trang biến mất nhưng:
     * **Thanh banner màu phía trên đầu trang** (`Đang giữ pin 5 phút (PL-0014) · D9-T1`) **không tự tắt**.
     * **Tồn kho `D9-T1` vẫn kẹt ở `3/10`** (không hồi về `4/10`), nút `Làm mới` bị mờ không bấm được.
     * Chỉ khi bấm F5 tải lại toàn bộ trang thì dữ liệu mới về đúng `4/10` và banner mới biến mất.
   * **Yêu cầu sửa:** Ngay khi API hủy giữ chỗ trả về thành công, cập nhật/refetch lại đồng bộ cả **store banner toàn cục** lẫn **danh sách tồn kho các quầy** (xử lý tránh ngắt request khi chuyển trạng thái).

2. **Lỗi chớp thông báo đỏ giả ngay lúc vừa bấm `Giữ pin 5 phút`:**
   * **Hiện tượng thực tế:** Ngay sau khi bấm `Giữ pin 5 phút (Quick Hold)`, modal chưa đóng ngay mà **bật lên cảnh báo màu đỏ**: *"Bạn đang có phiên giữ/mượn pin hoạt động — Đang giữ pin tại quầy D9-T1 (mã PL-0014)..."* — gây hiểu nhầm cho người dùng là thao tác bị lỗi, dù thực tế đã giữ thành công.
   * **Yêu cầu sửa:** Đóng modal ngay khi đặt giữ thành công và chuyển thẳng sang trạng thái hiển thị phiếu giữ + mã QR, không chạy lại check trùng phiên khi modal đang đóng.

3. **Không có nút đăng nhập nhanh cho buổi Thuyết trình cuối kỳ (3 phút lớp dùng thử):**
   * **Hiện tượng thực tế:** Xem bản đồ/tồn kho không cần đăng nhập (rất tốt), nhưng mọi thao tác thật (`Nhận chỗ`, `Báo cáo thực tế`, `Giữ pin 5 phút`) đều đẩy sang `/login` chỉ có ô gõ tài khoản/mật khẩu + đăng ký mới.
   * **Yêu cầu sửa (hoặc phương án buổi 15):** Thêm **1 nút `"Dùng thử nhanh (Tài khoản SV Demo)"`** ngay trên `/login` (hoặc ít nhất chuẩn bị sẵn 1 tài khoản SV demo cố định gửi kèm link lên Slack để cả lớp không phải tự đăng ký mới trong 3 phút dùng thử).

4. **Lỗi chức năng `Quên mật khẩu?` trên trang `/login` (Phát hiện từ kiểm thử thủ công):**
   * **Hiện tượng thực tế:** Khi bấm `Quên mật khẩu?` và gửi yêu cầu khôi phục, web/server **không trả về mã xác thực (OTP/email/token)** hoặc cơ chế phản hồi nào để người dùng kiểm tra và tiếp tục đặt lại mật khẩu.
   * **Yêu cầu sửa:**
     * *Phương án nhanh nhất & đúng tinh thần MVP (Khuyên dùng):* **Gỡ/ẩn liên kết `Quên mật khẩu?`** khỏi màn hình `/login` thay vì để lại một nút bấm bị hỏng (rất dễ mất điểm khi lớp hoặc thầy bấm thử trong 3 phút trải nghiệm).
     * *Phương án đầy đủ (nếu muốn giữ):* Hoàn thiện luồng trả mã xác thực (gửi email thật hoặc hiển thị mã xác nhận demo rõ ràng trên màn hình) và kiểm thử lại end-to-end.

5. **Rủi ro xung đột khi cả lớp (~30–40 sinh viên) dùng chung 1 tài khoản demo trong 3 phút trải nghiệm:**
   * **Hiện tượng thực tế:** Tài khoản `20232127` chỉ cho phép **1 phiên giữ/mượn pin hoạt động tại một thời điểm**. Nếu chia sẻ duy nhất 1 tài khoản này lên Slack cho cả lớp thử, người đầu tiên bấm `Giữ pin 5 phút` sẽ chiếm phiên và khiến toàn bộ lớp còn lại bị chặn bởi lỗi *"Bạn đang có phiên giữ/mượn pin hoạt động"*.
   * **Yêu cầu xử lý:** Tạo sẵn **5–10 tài khoản SV demo** (phân chia theo từng nhóm nghe trên Slack, mỗi nhóm 1 tài khoản riêng) hoặc bổ sung nút `"Dùng thử nhanh"` tự cấp phiên riêng/tài khoản demo dùng 1 lần.

6. **Nút `Gia hạn +30 phút` & `+60 phút` bị khóa cứng khi còn `> 5 phút` (KHÔNG DEMO LIVE ĐƯỢC & MÂU THUẪN LOGIC):**
   * **Hiện tượng thực tế:** Trên màn hình đang mượn (`#8` — `PL-D9-T1-03`), cả 2 nút gia hạn đều bị khóa (`disabled`) kèm dòng ghi chú *"Nút gia hạn chỉ mở khi thời hạn trả còn từ 5 phút trở xuống"*. Điều này **mâu thuẫn trực tiếp với mốc nhắc trả trước `10 phút`** (và đề xuất `15 phút` ở SI#2), đồng thời trong buổi Demo 5 phút Thứ 4 **không thể bấm thử gia hạn trực tiếp**. Thêm lỗi hiển thị: nút `Gia hạn +60 phút` dù bị khóa nhưng vẫn tô màu đỏ đặc trông giống nút đang bấm được.
   * **Yêu cầu sửa:** Nới điều kiện mở nút gia hạn (ví dụ: cho phép gia hạn khi còn `≤ 30 phút` hoặc mở sẵn cho tài khoản/chế độ demo khi quầy còn tồn kho), sửa giao diện mờ rõ ràng khi `disabled`, và bổ sung giờ hạn trả cụ thể (`05:12`), `Mã lượt mượn (#8)` cùng tùy chọn nhắc trả sớm `10/15 phút`.

7. **Lỗi kết nối cập nhật thời gian thực SSE (`GET /api/v1/me/lending/events` → `HTTP2_PROTOCOL_ERROR`):**
   * **Hiện tượng thực tế:** Kênh đồng bộ thời gian thực phía sinh viên liên tục báo lỗi giao thức HTTP/2 (đi kèm các request `active-desk`, `lending-status`, `logout` bị `net::ERR_ABORTED`), là nguyên nhân nền gây ra tình trạng banner/tồn kho đóng băng sau khi hủy giữ pin.
   * **Yêu cầu sửa:** Kiểm tra cấu hình reverse proxy / keep-alive / buffering cho SSE trên HTTP/2 (tắt proxy buffering, gửi heartbeat định kỳ) và đảm bảo refetch sạch sau mỗi mutation mà không tự abort request đang chạy.

---

### 🟠 P1 — Lỗi UX gây rối mắt & tăng gánh nặng ra quyết định (NÊN SỬA NGAY)

8. **Xóa `Chế độ tối (Dark mode)` & ẩn gọn các tính năng ngoài phạm vi trên UI:**
   * **Lý do:** `Chế độ tối` không nằm trong 6 chức năng lõi MVP, lại bắt người dùng thêm lựa chọn cấu hình không cần thiết và làm tăng gấp đôi diện tích lỗi tương phản màu sắc (đặc biệt là 4 màu trạng thái ổ cắm khi trình chiếu bằng máy chiếu trên lớp). Tương tự, `Trợ lý AI` và `Camera phát hiện` có `0/18` căn cứ phỏng vấn.
   * **Yêu cầu sửa (Low-risk sát ngày bảo vệ — chỉ ẩn UI, KHÔNG xóa code backend để tránh vỡ hệ thống):**
     * Gỡ bỏ nút chuyển `Chế độ tối` khỏi menu `Tiện ích` / tài khoản, chuẩn hóa **1 giao diện Sáng (Light mode)** duy nhất, sắc nét.
     * Ẩn `Trợ lý AI` (nút header + icon robot) và mục `Camera phát hiện` khỏi chú giải bản đồ chính.
     * **Tuyệt đối không đưa `3D`, `AI`, hay `Admin` vào kịch bản demo 5 phút.**

9. **Xóa bộ chọn thời lượng bị lặp đôi trong Modal giữ pin (`/lending`):**
   * Đang hiện cùng lúc cả **4 nút bấm** lẫn **1 ô dropdown** chọn cùng 4 mốc thời gian (`30p / 1h / 90p / 2h`).
   * **Đề xuất tối giản:** Chỉ giữ **4 nút chọn nhanh** (mặc định chọn sẵn `2 giờ`), **bỏ hẳn dropdown trùng**, **bỏ ô gõ `Mức pin laptop (%)`** (không cần thiết lúc khẩn cấp). Gộp nút `Giữ pin 5 phút` và `Hủy` trên cùng 1 hàng gọn gàng (hoặc bỏ nút `Hủy` vì đã có dấu `×`).

10. **Tối giản thanh điều khiển trên `/map` (chữa triệt để "hiệu ứng bánh mì"):**
   * **Xóa lặp trạng thái ca học:** Hiện chữ `Chuyển tiếp giữa ca` xuất hiện tới **3 lần** trên 1 hàng + thêm 1 khung cảnh báo thứ 4. Gom lại thành **duy nhất 1 nút chọn ca học** (`Ca 1 · 06:45–09:15 ▾`) kèm 1 dòng chú thích nhỏ khi đang ngoài giờ.
   * **Sửa dropdown `Tòa nhà`:** Hiện chọn `D9` xong màn hình vẫn đứng im ở Cấp 1 (và danh sách xổ ra tận 14 tòa trong khi 10 tòa không dùng được). Đổi thành **4 nút tab chọn thẳng 4 tòa hoạt động (`D9` · `TC` · `D4` · `TQB`)** — bấm vào là **nhảy thẳng vào tòa đó** luôn!
   * **Gom bộ lọc phụ (`Số cổng nhóm`, `Chuẩn cắm`, `Chỉ phòng còn ổ`):** Cho vào **1 nút `Bộ lọc ▾` có thể thu gọn/mở rộng** (đặc biệt trên điện thoại) để sơ đồ bàn hiện ngay trong màn hình đầu tiên mà không phải cuộn.

11. **Sửa Drawer chi tiết bàn (`D9-501 · A1` và `B1`):**
   * **Bàn không có ổ (`B1`):** Đang lặp **2 nút `Mượn pin 100W`** trong cùng 1 drawer, lại vẫn hiện mục `Báo cáo tình trạng bàn` dù bàn vốn không có ổ cắm (`0/0`). Chỉ giữ **1 nút `Mượn pin 100W ngay`** duy nhất và ẩn mục báo cáo hỏng ổ cắm trên bàn không có ổ.
   * **Bàn có ổ (`A1`):** Mặc định sẵn `1 cổng` (dùng nút `- 1 +` gọn thay vì dropdown lớn). Đưa nút **`Báo cáo thực tế`** lên vị trí dễ thấy (không giấu gập tận đáy drawer) và khi mở ra tự cuộn để thấy ngay nút `Gửi xác nhận trạng thái`.

12. **Biến gợi ý quầy gần nhất trên `TQB-T4` (`0/10`) thành nút bấm 1 chạm:**
   * Hiện dòng `Gần nhất còn pin: TQB-T3 (7 pin 100W)` mới chỉ là chữ tĩnh. Biến thành nút bấm **nhảy thẳng sang modal giữ pin tại `TQB-T3`** giúp sinh viên tiết kiệm thêm 1 lần tìm kiếm.

13. **Thiếu thông tin & lặp thành phần trên màn hình Đang mượn (`/lending`):**
   * Màn hình đang mượn thiếu giờ hạn trả cụ thể (`05:12`), thiếu `Mã lượt mượn (#8)` trong khi `/staff` lại yêu cầu tra cứu theo `Loan ID`, và chưa có tùy chọn nhắc trả sớm `10/15 phút`.
   * Dưới đáy trang `/lending` bị lặp thêm 1 tiêu đề rỗng `Lượt mượn pin 100W đang hoạt động` thứ hai; thanh banner `Xem pin 100W` trên đầu vẫn hiện thừa ngay khi đã đứng trong `/lending`; các thẻ quầy khác vẫn ghi *"Nhấn để chọn thời lượng & giữ pin 5 phút"* dù người dùng đang có lượt mượn hoạt động.

14. **Quá tải giao diện & rủi ro bấm nhầm trên Quầy trực (`/staff`):**
   * **Rủi ro bấm nhầm:** Vừa bấm `Giao pin` cho `#8` xong, ô `Trả pin` ở cột giữa **tự điền sẵn `Loan ID = 8`** (rất dễ bấm nhầm trả ngay sau khi vừa giao); nút `Xác nhận trả pin` trên dòng đang mượn chạy thẳng **không có hộp thoại xác nhận**; khung `Bổ sung tồn kho` điền sẵn số `2` và `1` kèm nút đỏ nổi ngay sát khu giao/trả.
   * **Quá tải & thiếu thông tin:** `Kho pin tại quầy` dàn **30 nút trạng thái** ngay màn hình chính (nên tách tab riêng); đầu trang `/staff` không hiện tổng tồn kho (`3/10` pin, `5/8` dây nối dài); dòng giữ chỗ ghi `Hết hạn 03:14:23` (giờ đồng hồ dễ nhầm thành 3 tiếng 14 phút, nên đổi thành đếm ngược `Còn 02:50`); placeholder sai mẫu (`PL-HOLD-...` thay vì `PL-0015`, và ô tìm lượt mượn ghi nhầm thành *"phiếu giữ chỗ"*); dòng lượt đang mượn `#8` thiếu tên SV và giờ hạn trả.

---

### 🟡 P2 — Lỗi hiển thị & trau chuốt giao diện (LÀM NẾU CÒN THỜI GIAN)

15. **Ẩn banner kỹ thuật WebGL:** Thanh xanh dài *`Thiết bị chưa hỗ trợ WebGL; đã tự động chuyển sang chế độ Bản vẽ 2D.`* chiếm diện tích và gây hoang mang cho người dùng thường. Tự động chuyển về 2D âm thầm và chỉ hiện tooltip nhẹ khi rê chuột vào nút `Mô hình 3D` đang mờ.
16. **Bỏ các khối bị lặp trên bản đồ:**
   * Cấp 3 (`Tầng 5`): Đang hiển thị lặp 2 danh sách giống hệt nhau của 8 phòng (trên bản vẽ và cột phải).
   * Cấp 4 (`D9-501`): Đang lặp 2 lần thanh chú giải màu; đồng thời nên **bỏ mục `Camera phát hiện`** khỏi chú giải chính vì không thuộc 6 chức năng lõi MVP (dễ bị thầy/lớp hỏi ngược khi Q&A).
   * Tòa `TQB` Cấp 2: Các tầng không có phòng học (`Tầng 10`–`Tầng 6`) xếp lên trên đẩy tầng sinh viên hay ngồi (`Tầng 5`–`Tầng 3`) tụt xuống dưới.
17. **Lưu ý khóa giờ Check-in (`06:45–21:30`):** Trong giờ học buổi 15 (Thứ 4 ban ngày) nút `Nhận chỗ` sẽ mở bình thường; tuy nhiên nếu nhóm luyện tập demo vào buổi tối sau `21:30` sẽ bị khóa — team dev cân nhắc thêm cấu hình mở cho tài khoản test/demo khi cần tổng duyệt tối.

---

## 5. Trạng thái Kiểm thử End-to-End

Toàn bộ luồng **Sinh viên (`20232127`) ↔ Quầy trực (`staff_d9`)** đã được **kiểm thử trọn vẹn 100% và dọn sạch dữ liệu**:
* Tạo phiếu giữ pin 5 phút `PL-0015` tại `D9-T1` (`4/10` → `3/10`) → mở mã QR.
* `staff_d9` giao pin trong **2 cú click** → lượt mượn `#8`, viên pin `PL-D9-T1-03` (`100%`, hạn `05:12`).
* Phía SV kiểm tra thanh banner toàn cục `/map`, đồng hồ đếm ngược 2 giờ `/lending`, trạng thái khóa 2 nút gia hạn và cảnh báo khi bấm lại thẻ quầy.
* `staff_d9` bấm `Xác nhận trả pin` (`200 OK`) → pin tự về `Đang sạc · 20%` → khôi phục `Sẵn sàng (100%)` → xác nhận lại trên `/lending`: **`D9-T1: 4/10 pin 100W`**, **`5/8 dây nối dài`**, không còn phiếu tồn đọng.

*(Chỉ còn tài khoản **`admin_hust`** chưa kiểm thử — phần quản trị nội bộ này không thuộc phạm vi giải quyết nỗi đau của sinh viên và Slide 7 của `最終発表の事前案内.pdf` cũng dặn không chia sẻ/giới thiệu trong Thuyết trình cuối kỳ.)*
