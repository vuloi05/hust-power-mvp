# HUST Power MVP

Ứng dụng MVP (Phase 2) hỗ trợ sinh viên HUST tìm bàn có ổ cắm trống và mượn sạc dự phòng laptop 100W tại các tòa **D9, TC, D4** và **Thư viện Tạ Quang Bửu (F3–F5)**, không cần đăng nhập hay thủ tục giấy tờ.

## Kiến trúc
- **Frontend**: React + Vite + Nginx (`http://localhost:3000`)
- **Backend**: Node.js + Express (`http://localhost:4000`)
- **Database**: PostgreSQL 16 (`db/init.sql` tự động tạo bảng & dữ liệu mẫu khi khởi tạo)
- **Docker**: Đóng gói qua `docker-compose.yml`

## Chạy nhanh bằng Docker
1. Mở Docker Desktop.
2. Chạy lệnh tại thư mục gốc:
   ```bash
   docker compose up --build
   ```
3. Mở trình duyệt:
   - Giao diện web: `http://localhost:3000`
   - Kiểm tra API: `http://localhost:4000/api/health`

Nếu muốn nạp lại dữ liệu mẫu ban đầu từ `db/init.sql`:
```bash
docker compose down -v
docker compose up --build
```

## 6 chức năng MVP đã cài đặt
1. **Sơ đồ mặt bằng & phân biệt màu sắc ổ cắm trống**: Hiển thị phòng học D9, TC, D4 và Thư viện F3–F5 kèm chú thích màu rõ ràng (Xanh ≥ 2 lỗ, Vàng 1 lỗ, Đỏ 0 lỗ, Xám không có ổ) và loại ổ (`Ổ tường` / `Ổ chia`).
2. **Tìm kiếm & lọc theo tòa nhà, ca học, số lỗ tối thiểu**: Tự động nhận diện ca học HUST hiện tại (`Kíp 1–4`, `Tự học tối`) theo giờ Việt Nam và lọc bàn ≥ 2–3 lỗ cho học nhóm.
3. **1 chạm rời chỗ, báo cáo thực tế & tự động reset cuối ca**: Nút 1 chạm cập nhật ổ cắm trống khi rời chỗ, 3 nút báo cáo thực tế tại phòng để chống giữ chỗ ảo, và tác vụ tự động reset trạng thái bàn khi hết ca học (kèm nút `Reset cuối ca (Demo)`).
4. **Kiểm tra tồn kho Pin 100W, giữ chỗ 5 phút & gợi ý quầy lân cận**: Hiển thị cáp đi kèm, công suất tương thích, ổ nối dài; giữ chỗ 5 phút tự hủy nếu quá hạn; **Quầy D4** mặc định 0/6 pin để demo tự động gợi ý sang **Quầy Thư viện (~2 phút đi bộ)**.
5. **Quét mã QR thẻ sinh viên mượn & trả pin siêu tốc trong 10 giây**: Nhập/chọn nhanh MSSV mô phỏng quét QR, tự động chuyển lượt giữ chỗ 5 phút thành lượt mượn 2 giờ và cập nhật tồn kho tức thì.
6. **Đồng hồ đếm ngược 2 giờ, nhắc trả trước 10 phút & gia hạn 30–60 phút**: Đếm ngược trực tiếp, cảnh báo khi còn ≤ 10 phút (có nút `Demo: Tua còn 9p30`), và cho phép gia hạn +30 / +60 phút nếu quầy còn dư pin.
