<!-- cspell:ignore SOFL SAHEP ĐBCL ĐTLT ĐTVT ĐHBK iCTSV LCĐ LCH TQB ltgk dtvt bktextile sofl is_estimated room_profile capacity_seats has_near_window LECTURE_TIERED CLASSROOM_COMPACT LIBRARY_STUDY LIBRARY_GROUP MODERATE COLLABORATIVE NO_OUTLET outlet_ports desks power_holds power_loans desk_reports desk_sessions -->
# Nguồn Tham Chiếu Danh Mục 127 Phòng Học & Tự Học HUST (Round 25 — Task T4)

- **Ngày tổng hợp**: `2026-12-08`
- **Phạm vi**: Toàn bộ 4 tòa nhà có hạ tầng Hust Power (`D9`, `D4`, `TC`, `TQB`) thuộc Đại học Bách khoa Hà Nội (HUST).
- **Quy tắc liêm chính dữ liệu**: Mọi mã phòng được đưa vào cơ sở dữ liệu đều đối chiếu từ văn bản kiểm định, lịch thi và cổng thông tin chính thức của HUST. Không tự suy diễn mã phòng; các phòng hành chính, phòng thí nghiệm, kho lưu trữ, tầng dịch vụ hoặc mã phòng chưa có xác thực chính thức được tách riêng vào mục loại trừ.

---

## 1. Quy Tắc `is_estimated` và Tính Toàn Vẹn Seed (`V2` vs `V22`)

1. **17 phòng gốc từ `seed/V2__seed_initial_data.sql`**:
   - Giữ nguyên toàn bộ thông số phòng, sơ đồ bàn (`desks`) và cổng ổ điện (`outlet_ports`) hiện hành.
   - Gán `is_estimated = FALSE` vì đây là tập phòng chuẩn hóa ban đầu đã gắn kịch bản kiểm thử vận hành.
2. **110 phòng bổ sung tại `seed/V22__complete_hust_rooms_d9_d4_tc_tqb.sql`**:
   - Gán bắt buộc `is_estimated = TRUE` do cấu hình bàn và vị trí ổ cắm được sinh từ mẫu hồ sơ chuẩn (`LECTURE_TIERED`, `CLASSROOM_COMPACT`, `LIBRARY_STUDY`, `LIBRARY_GROUP`), chưa qua khảo sát vật lý từng bàn.
   - Chỉ sinh trạng thái sạch (`AVAILABLE` ở các dãy biên có ổ cắm, `NO_OUTLET` ở dãy giữa); không tạo bất kỳ bản ghi vận hành mẫu nào (`desk_sessions`, `desk_reports`, `power_holds`, `power_loans`) để bảo đảm tương thích tuyệt đối với `prod/V8__clean_prod_demo_operational_data.sql`.
   - Bảo toàn bất biến `desks.free_ports = COUNT(outlet_ports WHERE status = 'AVAILABLE')` trên toàn bộ 127 phòng.

---

## 2. Danh Mục 12 Nguồn Chính Thức HUST Đã Đối Chiếu

| Ký hiệu | Liên kết chính thức | Phạm vi thông tin xác thực |
|---|---|---|
| `S1` | `https://hust.edu.vn/uploads/sys/quality-assurance/2019/05/cea-09-01-02-statistics-of-the-number-and-area-of-classrooms-and-lecture-halls.409987.21189.pdf` | Thống kê phòng học và giảng đường của Ban Đảm bảo chất lượng: mã phòng, diện tích và sức chứa thực tế tại D9 (37 phòng), D4 (27 phòng) và TC (39 phòng). |
| `S2` | `https://hust.edu.vn/uploads/sys/news/2016/10/ltgk20161-vien-dtvt.102791.4804.pdf` | Lịch thi giữa kỳ Viện ĐTVT: xác nhận bổ sung `TC-501`, `TC-502` (mỗi phòng bố trí 64 thí sinh) cùng nhiều phòng D9 và TC. |
| `S3` | `https://hust.edu.vn/vi/co-cau-to-chuc-bai-viet/trung-tam-dao-tao-lien-tuc.html` | Cơ cấu Trung tâm Đào tạo liên tục tại tầng 1 nhà TC: xác nhận `TC-103`, `TC-104`, `TC-106`..`TC-109` là phòng làm việc hành chính. |
| `S4` | `https://bktextile.hust.edu.vn/co-so-vat-chat` | Viện Dệt may - Da giầy và Thời trang: xác nhận `TC-107`, `TC-108`, `TC-108A`, `TC-109` đặt văn phòng và phòng thí nghiệm chuyên ngành. |
| `S5` | `https://sofl.hust.edu.vn/bai-viet/-/asset_publisher/ATrC9k30TC0S/content/hop-mat-au-xuan-2023-lc-lch` | Viện Ngoại ngữ (SOFL): xác nhận `D4-203` là văn phòng đoàn thể sinh viên. |
| `S6` | `https://library.hust.edu.vn/vi/node/34` | Bản đồ chức năng các tầng Thư viện Tạ Quang Bửu (Trung tâm Tri thức số): danh sách phòng tầng 1, 3, 4, 5. |
| `S7` | `https://library.hust.edu.vn/vi/node/57` | Hướng dẫn 5 phòng đọc chuyên đề (`P.313` luận văn, `P.402` A–P, `P.411` Q–S, `P.419` T–TJ, `P.526` TK–Z). |
| `S8` | `https://library.hust.edu.vn/vi/node/359` | Danh bạ đơn vị HUST: xác nhận văn phòng SOFL đặt tại tầng 2 nhà D4 (`D4-209`). |
| `S9` | `https://library.hust.edu.vn/vi/node/416` | Giờ phục vụ chính thức của 4 phòng tự học mở ngoài giờ (`P.301`, `P.303`, `P.401`, `P.418`) và các phòng đọc. |
| `S10` | `https://library.hust.edu.vn/vi/node/1362` | Quy định đăng ký cụm phòng học nhóm `P.501`–`P.508` tại TQB. |
| `S11` | `https://library.hust.edu.vn/sites/default/files/So%20do%20th%C6%B0%20vien%202022.pdf` | Sơ đồ mặt bằng Thư viện TQB (2022) dùng đối chiếu vị trí và các phòng nghiệp vụ/kho đóng tầng 1–5. |
| `S12` | `https://hust.edu.vn/vi/news/hoat-dong-chung/khong-gian-doi-moi-sang-tao-lien-nganh-dai-hoc-bach-khoa-ha-noi-hat-nhan-cua-mo-hinh-design-factory-chuan-quoc-te-655954.html` | Thông báo chính thức về Không gian Đổi mới sáng tạo (Design Factory) chiếm tầng 6–8 tòa TQB, không có mã phòng học công cộng. |

---

## 3. Phân Rã Theo Tầng & Toàn Bộ 127 Phòng Được Seed

| Tòa nhà | Các tầng có phòng | Giữ từ V2 (`is_estimated=FALSE`) | Bổ sung V22 (`is_estimated=TRUE`) | Tổng sau V22 | Ghi chú sức chứa & phạm vi |
|---|---|---:|---:|---:|---|
| `D9` | T1–T5 | 5 | 32 | 37 | Toàn bộ 32 phòng mới đối chiếu diện tích và sức chứa từ `S1` (224 / 144 / 84 / 32 chỗ); giữ nguyên `D9-201` (60 chỗ) của V2. |
| `D4` | T1, T2 (V2), T3–T5 | 3 | 25 | 28 | 25 phòng mới thuộc T1, T3, T4, T5 đều 40 chỗ (`S1`); T2 là khu văn phòng SOFL nên chỉ giữ `D4-201` từ V2. |
| `TC` | T2–T5 | 3 | 40 | 43 | 38 phòng mới từ `S1` cộng 2 phòng thi `TC-501`, `TC-502` từ `S2` (ước lượng 80 chỗ từ quy mô 64 chỗ thi); T1 là văn phòng/lab (`S3`, `S4`). |
| `TQB` | T3–T5 | 6 | 13 | 19 | Thư viện không công bố sức chứa từng phòng nên 13 phòng mới (`S6`, `S7`, `S9`, `S10`, `S11`) ước lượng theo chuẩn V2 (`36`–`48` chỗ). |
| **Tổng** | **T1–T5** | **17** | **110** | **127** | 100% mã phòng có nguồn xác minh; `0` mã suy đoán. |

### 3.1. Tòa D9 (37 phòng: 5 V2 + 32 V22)

- **Tầng 1 (7 phòng mới)**: `D9-101` (`LECTURE_TIERED`, 224, `S1`/`S2`), `D9-102`..`D9-104` (`CLASSROOM_COMPACT`, 84, `S1`), `D9-105` (`LECTURE_TIERED`, 144, `S1`/`S2`), `D9-106` (`LECTURE_TIERED`, 144, `S1`), `D9-107` (`CLASSROOM_COMPACT`, 32, `S1`).
- **Tầng 2 (1 V2 + 6 mới)**: `D9-201` (V2, `CLASSROOM_COMPACT`, 60), `D9-202`..`D9-204` (`CLASSROOM_COMPACT`, 84, `S1`), `D9-205`..`D9-206` (`LECTURE_TIERED`, 144, `S1`), `D9-207` (`CLASSROOM_COMPACT`, 32, `S1`).
- **Tầng 3 (2 V2 + 5 mới)**: `D9-301` (`LECTURE_TIERED`, 224, `S1`), `D9-302` (V2, `CLASSROOM_COMPACT`, 84), `D9-303`..`D9-304` (`CLASSROOM_COMPACT`, 84, `S1`), `D9-305` (`LECTURE_TIERED`, 144, `S1`), `D9-306` (V2, `LECTURE_TIERED`, 144), `D9-307` (`CLASSROOM_COMPACT`, 32, `S1`).
- **Tầng 4 (1 V2 + 7 mới)**: `D9-401` (V2, `LECTURE_TIERED`, 224), `D9-402`..`D9-407` (`CLASSROOM_COMPACT`, 84, `S1`), `D9-408` (`CLASSROOM_COMPACT`, 32, `S1`).
- **Tầng 5 (1 V2 + 7 mới)**: `D9-501` (V2, `LECTURE_TIERED`, 224), `D9-502`..`D9-507` (`CLASSROOM_COMPACT`, 84, `S1`), `D9-508` (`CLASSROOM_COMPACT`, 32, `S1`).

### 3.2. Tòa D4 (28 phòng: 3 V2 + 25 V22)

- **Tầng 1 (4 phòng mới)**: `D4-102`, `D4-103`, `D4-104`, `D4-105` (`CLASSROOM_COMPACT`, 40, `QUIET`, `S1`).
- **Tầng 2 (1 phòng V2)**: `D4-201` (V2, `CLASSROOM_COMPACT`, 40, `QUIET`).
- **Tầng 3 (1 V2 + 8 mới)**: `D4-301`, `D4-302` (V2), `D4-303`..`D4-309` (`CLASSROOM_COMPACT`, 40, `QUIET`, `S1`).
- **Tầng 4 (1 V2 + 8 mới)**: `D4-401`, `D4-402` (V2, 48 chỗ), `D4-403`..`D4-409` (`CLASSROOM_COMPACT`, 40, `QUIET`, `S1`).
- **Tầng 5 (5 phòng mới)**: `D4-501`, `D4-502`, `D4-503`, `D4-504`, `D4-505` (`CLASSROOM_COMPACT`, 40, `QUIET`, `S1`).

### 3.3. Tòa TC (43 phòng: 3 V2 + 40 V22)

- **Tầng 1**: Không seed phòng công cộng (văn phòng ĐTLT và phòng lab Dệt May).
- **Tầng 2 (1 V2 + 9 mới)**: `TC-204` (V2, `LECTURE_TIERED`, 156), `TC-205` (`LECTURE_TIERED`, 156, `S1`), `TC-207` (`LECTURE_TIERED`, 120, `S1`), `TC-208` (`CLASSROOM_COMPACT`, 84, `S1`), `TC-208A` (`CLASSROOM_COMPACT`, 40, `S1`), `TC-209`..`TC-211` (`CLASSROOM_COMPACT`, 84, `S1`), `TC-212`..`TC-213` (`CLASSROOM_COMPACT`, 96, `S1`).
- **Tầng 3 (1 V2 + 9 mới)**: `TC-301` (V2, `LECTURE_TIERED`, 120), `TC-304`..`TC-305` (`LECTURE_TIERED`, 156, `S1`), `TC-306` (`CLASSROOM_COMPACT`, 84, `S1`), `TC-307` (`LECTURE_TIERED`, 120, `S1`), `TC-308`..`TC-311` (`CLASSROOM_COMPACT`, 84, `S1`), `TC-312` (`LECTURE_TIERED`, 214, `S1`/`S2`).
- **Tầng 4 (1 V2 + 9 mới)**: `TC-402` (V2, `CLASSROOM_COMPACT`, 64), `TC-404`..`TC-405` (`LECTURE_TIERED`, 156, `S1`/`S2`), `TC-406` (`CLASSROOM_COMPACT`, 84, `S1`), `TC-407` (`LECTURE_TIERED`, 120, `S1`), `TC-408` (`CLASSROOM_COMPACT`, 84, `S1`), `TC-409`..`TC-411` (`LECTURE_TIERED`, 128, `S1`), `TC-412` (`LECTURE_TIERED`, 214, `S1`).
- **Tầng 5 (13 phòng mới)**: `TC-501`..`TC-502` (`CLASSROOM_COMPACT`, 80, `S2`), `TC-504`..`TC-505` (`LECTURE_TIERED`, 156, `S1`/`S2`), `TC-506` (`CLASSROOM_COMPACT`, 84, `S1`), `TC-507` (`LECTURE_TIERED`, 120, `S1`), `TC-508` (`CLASSROOM_COMPACT`, 84, `S1`), `TC-508A` (`CLASSROOM_COMPACT`, 40, `S1`), `TC-509`..`TC-513` (`CLASSROOM_COMPACT`, 80, `S1`).

### 3.4. Thư Viện TQB (19 phòng: 6 V2 + 13 V22)

- **Tầng 3 (3 V2 + 1 mới)**: `TQB-301` (V2, `LIBRARY_STUDY`, 48), `TQB-302` (V2, `LIBRARY_STUDY`, 48), `TQB-303` (V2, `LIBRARY_STUDY`, 48), `TQB-313` (`LIBRARY_STUDY`, 36, `S6`/`S7`/`S11`).
- **Tầng 4 (2 V2 + 3 mới)**: `TQB-401` (V2, `LIBRARY_STUDY`, 56), `TQB-402` (V2, `LIBRARY_STUDY`, 48), `TQB-411` (`LIBRARY_STUDY`, 48, `S6`/`S7`/`S9`/`S10`), `TQB-418` (`LIBRARY_STUDY`, 48, `S6`/`S9`/`S11`), `TQB-419` (`LIBRARY_STUDY`, 48, `S6`/`S7`/`S9`).
- **Tầng 5 (1 V2 + 9 mới)**: `TQB-501` (V2, `LIBRARY_GROUP`, 36), `TQB-502`..`TQB-508` (`LIBRARY_GROUP`, 36, `COLLABORATIVE`, `S6`/`S10`/`S11`), `TQB-509` (`LIBRARY_STUDY`, 48, `S6`/`S11`), `TQB-526` (`LIBRARY_STUDY`, 48, `S6`/`S7`/`S9`).

---

## 4. Danh Sách Phòng Loại Trừ (Không Seed)

| Tòa nhà | Nhóm phòng / Tầng bị loại trừ | Lý do loại trừ & Nguồn đối chiếu |
|---|---|---|
| `D9` | `D9-108..110`, `D9-208..210`, `D9-308..310`, `D9-409`, `D9-509` | Không xuất hiện trong danh mục kiểm kê phòng học chính thức `S1`. |
| `D4` | `D4-101`, `D4-106`, `D4-202..209`, `D4-506..509` | `D4-106` là điểm hỗ trợ tâm lý iCTSV; `D4-203` là văn phòng LCĐ-LCH (`S5`); `D4-209` là văn phòng SOFL (`S8`); các mã còn lại không có trong `S1` (tránh nhầm `D3-507` sang `D4-507`). |
| `TC` | Tầng 1 (`TC-101..113`), và `TC-201..203`, `TC-206`, `TC-302..303`, `TC-401`, `TC-403`, `TC-503` | Tầng 1 là văn phòng Trung tâm ĐTLT (`S3`) và xưởng/lab Dệt May (`S4`); các mã tầng 2–5 còn lại không có trong `S1` hoặc `S2`. |
| `TQB` | Tầng 1–2 (`TQB-102,111,121,124,125,204,211,213,220,227,228`), `TQB-304,306,320,321`, `TQB-404`, `TQB-511,518,525`, Tầng 6–10 | Tầng 1–2 là khu mượn/trả, kho và văn phòng (`S6`, `S11`); `304/306/320/404/518` là bộ phận nghiệp vụ/họp/kho lưu (`S6`); tầng 6–8 là Design Factory (`S12`); tầng 9–10 là tầng kỹ thuật. |
