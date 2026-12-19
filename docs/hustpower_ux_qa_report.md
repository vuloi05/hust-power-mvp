# Báo cáo Đánh giá Sản phẩm & UX — Hust Power (`https://hustpower.id.vn`)

> [!NOTE]
> **Bối cảnh kiểm thử (20/12/2026 — Góc nhìn người dùng cuối, không đọc code):**
> - **Môi trường:** Web live `https://hustpower.id.vn` — kiểm tra cả **Chế độ Khách (chưa đăng nhập)** trên Desktop (`1280×800`) & Mobile (`390×844`) và **Chế độ Sinh viên đã đăng nhập** (`Trương Duy Huy — 20232127`).
> - **Góc nhìn đánh giá:** Độ đầy đủ 6 chức năng lõi MVP, khả năng tự hiểu không cần giải thích, chuẩn bị cho **Thuyết trình cuối kỳ (Thứ 4, 23/12)**, và đặc biệt là **gánh nặng ra quyết định (Decision Fatigue — hiệu ứng "mua bánh mì")**.
> - **Dữ liệu sau kiểm thử:** Toàn bộ phiếu giữ pin thử (`PL-0014`) đã được hủy sạch và xác nhận hoàn trả tồn kho `4/10` tại `D9-T1`.

![Màn hình chính /map của Hust Power ghi nhận các điểm gây rối mắt và lặp thông tin](./images/hustpower_map_audit.png)

---

## 1. Tóm tắt Đánh giá Tổng thể (6 Chức năng lõi)

| # | Chức năng lõi MVP | Trạng thái hiện tại | Nhận xét dưới góc nhìn người dùng |
| :-: | --- | --- | --- |
| **1** | Sơ đồ 4 tòa (`D9, TC, D4, TQB`) + chú giải màu | **Hoạt động tốt** | Vào thẳng không bị chặn login. Tìm phòng `D9-501`, `TC-204` mượt. Tuy nhiên bản đồ khuôn viên quá nhiều tòa chỉ-xem (`C1, C2, C7, B1...`), tòa `TC` bị tụt dưới mép cuộn. |
| **2** | Lọc tòa, tự nhận ca học, lọc nhóm `≥2–3` lỗ | **Hoạt động nhưng quá rối** | Các bộ lọc hoạt động, nhưng dàn quá nhiều ô cùng lúc; chọn tòa trong dropdown `Tòa nhà` **không tự nhảy vào tòa đó**. |
| **3** | 1 chạm `Rời chỗ` + Auto-reset + `Báo cáo thực tế` | **Bị khóa ngoài giờ / Nút bị giấu** | Ngoài khung `06:45–21:30` nút `Nhận chỗ` bị khóa cứng (kể cả khi chọn xem `Ca 1`). Nút `Báo cáo tình trạng bàn` bị gập gọn ở tận đáy drawer, mở ra thì nút `Gửi` bị khuất màn hình. |
| **4** | Tồn kho pin `100W` + giữ `5 phút` + gợi ý quầy gần nhất khi `0/N` | **Tốt, nhưng còn lỗi đồng bộ & dư ô chọn** | Quầy `TQB-T4` (`0/10`) đã khóa nút chuẩn và hiện gợi ý `TQB-T3 (7 pin 100W)`. Cảnh báo `180W` rõ. **Gặp lỗi bug đồng bộ P0 khi tạo/hủy giữ pin** và modal đặt giữ bị lặp 2 bộ chọn thời lượng. |
| **5** | Quét QR thẻ SV mượn/trả trong `10 giây` | **Phía SV ổn; chưa test phía Staff** | Phía sinh viên tạo phiếu `PL-0014` và mở mã QR nhanh. *(Chưa test được bước quét QR tại quầy vì phiên đăng nhập là tài khoản Sinh viên — cần test thêm với `staff_d9`.)* |
| **6** | Đếm ngược `2 giờ` + nhắc trả + gia hạn `30–60p` | **Chưa test thực tế** | Cần có phiên mượn pin đang hoạt động (sau khi `staff_d9` quét xác nhận giao pin) mới kiểm tra được luồng đếm ngược & gia hạn. |

---

## 2. Phân tích "Hiệu ứng Mua Bánh Mì" (Decision Fatigue / Quá tải Lựa chọn)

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

## 3. Danh sách Lỗi & Điểm Cần Sửa (Phân loại Ưu tiên cho Team Dev)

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

---

### 🟠 P1 — Lỗi UX gây rối mắt & tăng gánh nặng ra quyết định (NÊN SỬA NGAY)

4. **Xóa bộ chọn thời lượng bị lặp đôi trong Modal giữ pin (`/lending`):**
   * Đang hiện cùng lúc cả **4 nút bấm** lẫn **1 ô dropdown** chọn cùng 4 mốc thời gian (`30p / 1h / 90p / 2h`).
   * **Đề xuất tối giản:** Chỉ giữ **4 nút chọn nhanh** (mặc định chọn sẵn `2 giờ`), **bỏ hẳn dropdown trùng**, **bỏ ô gõ `Mức pin laptop (%)`** (không cần thiết lúc khẩn cấp). Gộp nút `Giữ pin 5 phút` và `Hủy` trên cùng 1 hàng gọn gàng (hoặc bỏ nút `Hủy` vì đã có dấu `×`).

5. **Tối giản thanh điều khiển trên `/map` (chữa triệt để "hiệu ứng bánh mì"):**
   * **Xóa lặp trạng thái ca học:** Hiện chữ `Chuyển tiếp giữa ca` xuất hiện tới **3 lần** trên 1 hàng + thêm 1 khung cảnh báo thứ 4. Gom lại thành **duy nhất 1 nút chọn ca học** (`Ca 1 · 06:45–09:15 ▾`) kèm 1 dòng chú thích nhỏ khi đang ngoài giờ.
   * **Sửa dropdown `Tòa nhà`:** Hiện chọn `D9` xong màn hình vẫn đứng im ở Cấp 1 (và danh sách xổ ra tận 14 tòa trong khi 10 tòa không dùng được). Đổi thành **4 nút tab chọn thẳng 4 tòa hoạt động (`D9` · `TC` · `D4` · `TQB`)** — bấm vào là **nhảy thẳng vào tòa đó** luôn!
   * **Gom bộ lọc phụ (`Số cổng nhóm`, `Chuẩn cắm`, `Chỉ phòng còn ổ`):** Cho vào **1 nút `Bộ lọc ▾` có thể thu gọn/mở rộng** (đặc biệt trên điện thoại) để sơ đồ bàn hiện ngay trong màn hình đầu tiên mà không phải cuộn.

6. **Sửa Drawer chi tiết bàn (`D9-501 · A1` và `B1`):**
   * **Bàn không có ổ (`B1`):** Đang lặp **2 nút `Mượn pin 100W`** trong cùng 1 drawer, lại vẫn hiện mục `Báo cáo tình trạng bàn` dù bàn vốn không có ổ cắm (`0/0`). Chỉ giữ **1 nút `Mượn pin 100W ngay`** duy nhất và ẩn mục báo cáo hỏng ổ cắm trên bàn không có ổ.
   * **Bàn có ổ (`A1`):** Mặc định sẵn `1 cổng` (dùng nút `- 1 +` gọn thay vì dropdown lớn). Đưa nút **`Báo cáo thực tế`** lên vị trí dễ thấy (không giấu gập tận đáy drawer) và khi mở ra tự cuộn để thấy ngay nút `Gửi xác nhận trạng thái`.

7. **Biến gợi ý quầy gần nhất trên `TQB-T4` (`0/10`) thành nút bấm 1 chạm:**
   * Hiện dòng `Gần nhất còn pin: TQB-T3 (7 pin 100W)` mới chỉ là chữ tĩnh. Biến thành nút bấm **nhảy thẳng sang modal giữ pin tại `TQB-T3`** giúp sinh viên tiết kiệm thêm 1 lần tìm kiếm.

---

### 🟡 P2 — Lỗi hiển thị & trau chuốt giao diện (LÀM NẾU CÒN THỜI GIAN)

8. **Ẩn banner kỹ thuật WebGL:** Thanh xanh dài *`Thiết bị chưa hỗ trợ WebGL; đã tự động chuyển sang chế độ Bản vẽ 2D.`* chiếm diện tích và gây hoang mang cho người dùng thường. Tự động chuyển về 2D âm thầm và chỉ hiện tooltip nhẹ khi rê chuột vào nút `Mô hình 3D` đang mờ.
9. **Bỏ các khối bị lặp trên bản đồ:**
   * Cấp 3 (`Tầng 5`): Đang hiển thị lặp 2 danh sách giống hệt nhau của 8 phòng (trên bản vẽ và cột phải).
   * Cấp 4 (`D9-501`): Đang lặp 2 lần thanh chú giải màu; đồng thời nên **bỏ mục `Camera phát hiện`** khỏi chú giải chính vì không thuộc 6 chức năng lõi MVP (dễ bị thầy/lớp hỏi ngược khi Q&A).
   * Tòa `TQB` Cấp 2: Các tầng không có phòng học (`Tầng 10`–`Tầng 6`) xếp lên trên đẩy tầng sinh viên hay ngồi (`Tầng 5`–`Tầng 3`) tụt xuống dưới.
10. **Giữ 1 nút `Trợ lý AI` duy nhất:** Hiện có đồng thời cả nút `Trợ lý AI` trên thanh header lẫn icon robot tròn ở góc dưới phải màn hình.
11. **Lưu ý khóa giờ Check-in (`06:45–21:30`):** Trong giờ học buổi 15 (Thứ 4 ban ngày) nút `Nhận chỗ` sẽ mở bình thường; tuy nhiên nếu nhóm luyện tập demo vào buổi tối sau `21:30` sẽ bị khóa — team dev cân nhắc thêm cấu hình mở cho tài khoản test/demo khi cần tổng duyệt tối.

---

## 4. Điểm cần kiểm tra bổ sung (Nếu cần test luồng Staff & Admin)

Phiên kiểm tra vừa rồi được đăng nhập bằng tài khoản **Sinh viên (`20232127`)**, nên **luồng quầy trực (`staff_d9`)** gồm:
* Quét QR giao pin trong `10 giây` → chuyển từ giữ chỗ `5 phút` sang đang mượn `2 giờ`
* Thanh đếm ngược `2 giờ` + cảnh báo trả sớm `10/15 phút` + bấm `Gia hạn 30–60 phút`
* Quét QR trả pin & đồng bộ hoàn tồn kho
* Quản trị trên `admin_hust`

...chưa được chạy thực tế trong lượt này. Nếu cần kiểm tra trọn vẹn 2 tài khoản `staff_d9` và `admin_hust`, hãy đăng xuất tài khoản sinh viên hiện tại và đăng nhập `staff_d9` trên trình duyệt để mình chạy tiếp phần 2 và bổ sung vào báo cáo này.
