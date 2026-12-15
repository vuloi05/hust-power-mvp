<!-- cspell:ignore SOFL SAHEP SEEE SME SMSE FAMI SoICT CTSV QLĐT ĐBCL ĐTVT iCTSV LCĐ LCH TQB ltgk VietQR NAPAS CONINCO LangGraph checkpointer Elitech quanh doanh CVHT phun -->
# Nguồn Tham Chiếu 14 Tòa Nhà HUST, Khuôn Viên 3D & Thực Hành UX AI/QR (Round 27)

- **Ngày tổng hợp**: `2026-12-10`
- **Phạm vi**:
  - **T2a**: Đối chiếu số tầng, chức năng từng tầng và danh mục mã phòng xác thực cho toàn bộ **14 tòa nhà HUST** (`D9, D4, TC, TQB` đang bật PowerLink; `C1, C2, C7, D3, D3-5, D5, D6, D7, D8, B1` chỉ xem ngữ cảnh).
  - **T3a**: Địa giới khuôn viên thực tế, hàng rào ranh giới quanh 5 trục đường, 3 cổng chính (gồm vị trí lùi `~20 m` của `Cổng Parabol`), `Hồ Tiền`, `Quảng trường C1` và `Sân vận động Bách Khoa`.
  - **T5e & T6d**: Thực hành chuẩn ngành về agent gọi công cụ không làm rò rỉ tên hàm nội bộ và trải nghiệm thẻ/màn hình QR đếm ngược kiểu ngân hàng.
- **Quy tắc liêm chính dữ liệu**: Chỉ ghi nhận các mã phòng có thể kiểm chứng trực tiếp trên tài liệu kiểm định chất lượng, lịch thi hoặc cổng thông tin chính thức của Đại học Bách khoa Hà Nội (`hust.edu.vn`, `soict.hust.edu.vn`, `seee.hust.edu.vn`, `sme.hust.edu.vn`, `sofl.hust.edu.vn`, `library.hust.edu.vn`) và hình học OpenStreetMap (`ODbL`). Không tự suy diễn mã phòng; các tầng chỉ đặt phòng thí nghiệm/văn phòng chuyên môn hoặc chưa có mã phòng công khai được ghi nhận trung thực là chưa có dữ liệu phòng xác thực công khai. Không sao chép nguyên văn nội dung từ nguồn ngoài.

---

## 1. Danh Mục Nguồn Đối Chiếu Chính Thức (T2a & T3a)

| Ký hiệu | Liên kết chính thức | Ngày kiểm chứng / phát hành | Nội dung chứng minh |
| --- | --- | --- | --- |
| `S1` | `https://hust.edu.vn/uploads/sys/quality-assurance/2019/05/cea-09-01-02-statistics-of-the-number-and-area-of-classrooms-and-lecture-halls.409987.21189.pdf` | `2019-05` (tải và đối chiếu trực tiếp `2026-12-10`) | Bảng kiểm kê chính thức (6 trang, 258 dòng) của Ban Đảm bảo chất lượng HUST: mã phòng, diện tích (`m2`) và số chỗ ngồi thực tế tại `B1` (13 phòng), `C1` (`C1-302`), `D3-5` (8 phòng), `D3` (12 phòng), `D4` (27 phòng), `D5` (18 phòng), `D6` (19 phòng, chỉ từ tầng 1 đến tầng 4), `D7` (25 phòng), `D8` (31 phòng tầng 2–5), `D9` (37 phòng), `TC` (40 phòng). |
| `S2` | `https://hust.edu.vn/uploads/sys/news/2016/10/ltgk20161-vien-dtvt.102791.4804.pdf` | `2016-10` (kiểm chứng `2026-12-10`) | Lịch thi giữa kỳ Viện ĐTVT: xác thực bổ sung `D6-309`, tái xác nhận `D3,5-201`, `D6-206`, `TC-501`, `TC-502`. |
| `S3` | `https://hust.edu.vn/vi/co-cau-to-chuc-bai-viet/phong-ban-trung-tam-50716.html` | `2026-12-10` | Danh bạ chính thức các Ban/Phòng/Trung tâm: xác thực các phòng tầng 1–3 nhà `C1` (`C1-101..102`, `109..110`, `113`, `118`, `120..121`, `C1-201`, `204`, `218`, `225`, `C1-304..307`, `309..310`, `313..315`, `317`) và `905A - TV Tạ Quang Bửu`. |
| `S4` | `https://hust.edu.vn/vi/co-cau-to-chuc-bai-viet/ban-cong-tac-sinh-vien.html`, `https://hust.edu.vn/vi/co-cau-to-chuc-bai-viet/ban-dao-tao.html`, `https://hust.edu.vn/vi/co-cau-to-chuc-bai-viet/van-phong-dai-hoc.html` | `2026-12-10` | Xác thực bổ sung `C1-102`, `C1-103`, `C1-105`, `C1-106`, `C1-107`, `C1-108`, `C1-114`, `C1-217`, `C1-219`, `C1-318` (phòng bảo vệ luận án) và xác nhận đơn vị trực vận hành `Hội trường C2`. |
| `S5` | `https://hust.edu.vn/vi/co-cau-to-chuc-bai-viet/cac-to-chuc-doan-the.html` | `2026-12-10` | Xác thực cụm văn phòng tầng 2 nhà `C2`: `C2-207`, `C2-208`, `C2-214`, `C2-215`, `C2-216`. |
| `S6` | `https://hust.edu.vn/vi/co-cau-to-chuc-bai-viet/truong-khoa-vien-dao-tao.html` | `2026-12-10` | Xác thực văn phòng các Trường/Khoa: `D3-106`, `D3-306`, `B1-505`, `C7-E605`, `614M - C7`, `M310 - C7`, `M321 - C7`, `D8-706`. |
| `S7` | `https://hust.edu.vn/vi/co-cau-to-chuc-bai-viet/danh-sach-cac-vien-trung-tam-nghien-cuu-34398.html` | `2026-12-10` | Xác thực chức năng tầng 6 và tầng 8 tòa `TQB` (`Phòng 609`, `Phòng 618`, `Phòng 817 - Tòa nhà Thư viện Tạ Quang Bửu`). |
| `S8` | `https://soict.hust.edu.vn/`, `https://soict.hust.edu.vn/lien-he`, `https://soict.hust.edu.vn/huong-dan-thuc-hien-thuc-tap-doanh-nghiep-cho-hoc-vien-cao-hoc-ky-2024-1.html`, `https://soict.hust.edu.vn/le-khanh-thanh-khong-gian-dao-tao-hust-naver-ai-space.html`, `https://soict.hust.edu.vn/lich-truc-co-van-hoc-tap.html` | `2020-10`..`2025-10` | Xác thực `B1-407B`, `B1-409`, `B1-504` (`HUST-NAVER AI Space`), `B1-505` (Văn phòng SoICT), `B1-601`, `B1-704`, `B1-801`, `B1-803`, `B1-901`, `C7-223`, `D7-201` và trung tâm `BK.AI` tại tầng 10 nhà `B1`. |
| `S9` | `https://seee.hust.edu.vn/vi/`, `https://sme.hust.edu.vn/vi/contact/`, `https://sofl.hust.edu.vn/lien-he/` | `2024`..`2026-12-10` | Xác thực địa chỉ trực tiếp trên cổng đơn vị: `Phòng E.605, Nhà C7` (SEEE), `P.614M - C7` (SME) và `M312 - C7` (Khoa Ngoại ngữ SOFL). |
| `S10` | `https://coninco.com.vn/`, `https://hust.edu.vn/` (dự án SAHEP tòa `C7`, khánh thành `2023-06-22`) | `2023-06` | Xác thực `C7` gồm `1` tầng hầm + `8` tầng nổi sử dụng chính (~40.000 m2, hình khối chữ `E`/`M`), cộng tầng kỹ thuật đỉnh trên hai tháp Bắc-Nam tạo chiều cao tương đương `9` cấp theo OSM (`1184245750`, `1184245751`). |
| `S11` | `https://www.openstreetmap.org/relation/16092230` (API `0.6/map`, `2026-12-10`) | `2026-12-10` (ODbL) | Xác thực số tầng `building:levels` cho các tòa (`D3: 5`, `D3-5: 5`, `D5: 5`, `D4: 5`, `D6: 4`, `D7: 5`, `D8: 11`, `D9: 5`, `TQB: 10`, `TC: 5`, `C2: 2`, `C7 parts: 9`, `B1 tower: 10`), ranh giới khuôn viên (`way 1189683385`, `1189683387`, `1189683393`, `210721031`), `Hồ Tiền` (`136161119`), `Quảng trường C1` (`1219188529`) và tọa độ các nút cổng. |
| `S12` | `https://library.hust.edu.vn/vi/node/34`, `node/57`, `node/416`, `node/1362`, `ROUND25_ROOMS_SOURCES.md` | `2026-12-08` | Phân bổ tầng 1–5 thư viện `TQB`, 19 phòng tự học/học nhóm đã seed (`TQB-301..526`) và tầng 6–8 (`Design Factory`, nghiên cứu). |
| `S13` | `https://vov.vn/`, `https://znews.vn/`, `https://cafef.vn/` (tin di dời Cổng Parabol `12/2026`) | `2026-12-07` | Xác thực việc di dời nguyên khối `Cổng Parabol` (1965, ~40 tấn) lùi vào phía trong khuôn viên `~20 m` từ chỉ giới đường Giải Phóng để mở rộng đường Giải Phóng. |

---

## 2. Kiểm Chứng 14 Tòa Nhà HUST: Số Tầng, Chức Năng Từng Tầng & Phòng Xác Thực (T2a)

### 2.1. Bảng Đối Soát Số Tầng & Phạm Vi Phòng (Toàn Bộ 14 Tòa)

| Mã | Tên tòa nhà | Trạng thái PowerLink | Số tầng `V2` (DB) | Số tầng `hustCampusLayout.ts` | Số tầng xác thực từ nguồn | Chênh lệch cần lưu ý cho Phase 0 / `V24` | Số phòng xác thực |
| --- | --- | --- | --- | --- | --- | --- | ---: |
| `D9` | Giảng đường D9 | Bật (`D9-T1`) | `5` | `5` | `5` (`OSM`, `S1`) | Khớp hoàn toàn | `37` (đã seed) |
| `D4` | Giảng đường D4 | Bật (`D4-T1`) | `5` | `5` | `5` (`OSM`, `S1`) | Khớp hoàn toàn | `28` (đã seed) |
| `TC` | Tòa nhà TC | Bật (`TC-T1`) | `5` | `5` | `5` (`OSM`, `S1`, `S2`) | Khớp hoàn toàn | `43` (đã seed) |
| `TQB` | Thư viện Tạ Quang Bửu | Bật (`TQB-T3`, `TQB-T4`) | `10` | `10` | `10` (`OSM`, `S7`, `S12`) | Khớp hoàn toàn | `19` (đã seed) |
| `C1` | Tòa nhà C1 (Hành chính Trung tâm) | Chỉ xem | `4` | `4` | `4` (lịch sử kiến trúc 1965; phòng công khai tại T1–T3) | Khớp `4` tầng; T4 chưa có mã phòng công khai | `32` |
| `C2` | Hội trường C2 | Chỉ xem | `3` | `3` | `2` tầng kết cấu chính (`OSM`) + khối mái/ban công hội trường (`3` cấp khối 3D) | Giữ `3` cấp cho cắt lớp 3D hoặc ghi chú rõ tầng 3 là ban công/kỹ thuật | `5` |
| `C7` | Tòa nhà C7 (SAHEP Thông minh) | Chỉ xem | `9` | `9` | `8` tầng nổi sử dụng + tầng kỹ thuật đỉnh/tháp `9` cấp (`OSM`, `S10`) + `1` hầm | Giữ `9` tầng khớp `OSM`/`hustCampusLayout.ts` (T9 ghi nhãn kỹ thuật) | `6` |
| `D3` | Giảng đường D3 | Chỉ xem | `5` | `5` | `5` (`OSM`, `S1`, `S6`) | Khớp hoàn toàn | `14` |
| `D3-5` | Giảng đường D3-5 | Chỉ xem | `5` | `5` | `5` (`OSM`, `S1`, `S2`) | Khớp hoàn toàn | `8` |
| `D5` | Giảng đường D5 | Chỉ xem | `5` | `5` | `5` (`OSM`, `S1`) | Khớp hoàn toàn (T3 không có phòng học công cộng trong `S1`) | `18` |
| `D6` | Giảng đường D6 | Chỉ xem | `5` | `4` | **`4`** (`OSM way 158465678`, `S1` chỉ có T1–T4) | **Phát hiện lệch**: `V2` ghi `floor_count = 5` trong khi `OSM` và `S1` đều là **`4` tầng**; đề xuất cập nhật về `4` trong `V24` | `20` |
| `D7` | Giảng đường D7 | Chỉ xem | `5` | `5` | `5` (`OSM`, `S1`, `S8`) | Khớp hoàn toàn | `26` |
| `D8` | Tòa nhà D8 (Công nghệ cao) | Chỉ xem | `11` | `11` | `11` (`OSM`, `S1`, `S6`) | Khớp hoàn toàn | `32` |
| `B1` | Tòa nhà B1 (SoICT) | Chỉ xem | `10` | `10` | `10` (`OSM`, `S1`, `S8`) | Khớp hoàn toàn | `22` |

- **Tổng kết toàn trường**: `127` phòng đã seed ở 4 tòa PowerLink + **`183` phòng có nguồn xác thực** ở 10 tòa ngữ cảnh = **`310` phòng xác thực** (`0` mã phòng suy diễn).

### 2.2. Kiểm Chứng 3 Ví Dụ Quy Ước Tên Phòng Trong Rule 01

1. **`D3,5-201`**: **Xác thực 100%** tại `S1` (STT 20, `151,98 m2`, `192` chỗ ngồi) và `S2` (phòng thi giữa kỳ ĐTVT).
2. **`B1-301a`**: **Xác thực 100%** tại `S1` (STT 10, `40 m2`, `48` chỗ ngồi).
3. **`C7-E301`**: **Chưa tìm thấy bằng chứng công khai** trên `hust.edu.vn`, `seee.hust.edu.vn`, `sme.hust.edu.vn`, `soict.hust.edu.vn` hay `sofl.hust.edu.vn` (đã kiểm tra trực tiếp `2026-12-10`). Trong thực tế, `C7` dùng các ký hiệu dạng `C7-223`, `C7-E605`, `614M - C7`, `M312 - C7`. Do đó, **`C7-E301` chỉ được giữ làm ví dụ định dạng trong tài liệu mô tả, tuyệt đối không đưa vào dữ liệu seed phòng thật**.

### 2.3. Chi Tiết Chức Năng Từng Tầng & Mã Phòng Xác Thực Của 10 Tòa Ngữ Cảnh

#### A. `C1` — Tòa nhà C1 (Hành chính Trung tâm, 4 tầng)

- **Tầng 1** (Tiếp nhận sinh viên & Ban chức năng): `C1-101`, `C1-102`, `C1-103`, `C1-105` (Ban CTSV — `S3`, `S4`); `C1-106`, `C1-107`, `C1-108`, `C1-109`, `C1-110` (Ban Đào tạo — `S3`, `S4`); `C1-113`, `C1-114` (Văn thư, Văn phòng Đại học, Công đoàn — `S3`, `S4`); `C1-118` (Ban Hợp tác đối ngoại — `S3`); `C1-120`, `C1-121` (Ban Cơ sở vật chất — `S3`). *(14 phòng)*
- **Tầng 2** (Ban Giám đốc & Văn phòng Đảng ủy/Tổ chức): `C1-201` (Ban Xúc tiến đầu tư & Hạ tầng — `S3`); `C1-204` (Ban Tổ chức - Nhân sự — `S3`); `C1-217`, `C1-218`, `C1-219` (Văn phòng Ban Giám đốc / Văn phòng Đại học — `S3`, `S4`); `C1-225` (Văn phòng Đảng ủy — `S3`, `S4`). *(6 phòng)*
- **Tầng 3** (Giảng đường/Hội thảo, Tài chính, KH&CN, ĐBCL, Sau đại học): `C1-302` (`151 m2`, `225` chỗ — `S1`); `C1-304`, `C1-305`, `C1-306`, `C1-307` (Ban Tài chính - Kế hoạch — `S3`); `C1-309`, `C1-310` (Ban KH&CN — `S3`); `C1-313`, `C1-314`, `C1-315` (Ban Quản lý chất lượng — `S3`); `C1-317` (Pháp chế — `S3`, `S4`); `C1-318` (Phòng bảo vệ luận văn/luận án Sau đại học — `S4`). *(12 phòng; tổng `32` phòng)*
- **Tầng 4**: Chưa có dữ liệu phòng công khai được xác thực (khối làm việc/lưu trữ/kỹ thuật).

#### B. `C2` — Hội trường C2 (2 tầng kết cấu chính / 3 cấp khối 3D)

- **Tầng 1**: Sảnh đón tiếp và hạ tầng phụ trợ — *chưa có dữ liệu phòng xác thực công khai*.
- **Tầng 2**: Khu Hội trường C2 (`~1.000` chỗ — `S4`) và văn phòng đoàn thể/cựu sinh viên: `C2-207`, `C2-208`, `C2-214`, `C2-215`, `C2-216` (`S5`). *(5 phòng)*
- **Tầng 3 (Ban công / khối mái dốc hội trường)**: Khu vực ban công khán đài và kỹ thuật âm thanh/ánh sáng — *chưa có dữ liệu phòng xác thực công khai*.

#### C. `C7` — Tòa nhà C7 (SAHEP Thông minh, 8 tầng nổi sử dụng + tầng 9 kỹ thuật tháp + 1 hầm)

- **Tầng 1**: Sảnh chính, khu thực hành/PTN khối Điện - Điện tử và Cơ khí — *chưa có mã phòng công khai xác thực qua URL trực tiếp*.
- **Tầng 2**: Giảng đường/seminar & học thuật liên ngành: `C7-223` (`S8`). *(1 phòng)*
- **Tầng 3**: Văn phòng Khoa Ngoại ngữ (SOFL) và các đơn vị: `C7-M310` (`M310 - C7`, `S6`), `C7-M312` (`M312 - C7`, `S9`), `C7-M321` (`M321 - C7`, `S6`). *(3 phòng)*
- **Tầng 4–5**: Hệ thống phòng thí nghiệm chuyên sâu và nghiên cứu thuộc dự án SAHEP (`SEEE` & `SME`) — *chưa có danh mục mã phòng giảng đường công khai xác thực trực tiếp*.
- **Tầng 6**: Văn phòng **Trường Điện - Điện tử (SEEE)** tại `C7-E605` (`S6`, `S9`) và Văn phòng **Trường Cơ khí (SME)** tại `C7-614M` (`S6`, `S9`). *(2 phòng; lưu ý tổng `C7` hiện xác thực được `1 + 3 + 2 = 6` phòng chính thức qua URL kiểm chứng trực tiếp).*
- **Tầng 7–8**: Phòng thí nghiệm chuyên sâu, phòng họp và bộ môn nghiên cứu SEEE/SME — *chưa có mã phòng công khai xác thực qua URL trực tiếp*.
- **Tầng 9**: Tầng kỹ thuật cơ điện đỉnh hai tháp Bắc-Nam (`S10`, `S11`).

#### D. `D3` — Giảng đường D3 (5 tầng)

- **Tầng 1**: `D3-101` (`234` chỗ — `S1`), `D3-106` (văn phòng đơn vị đào tạo — `S6`). *(2 phòng)*
- **Tầng 2**: `D3-201` (`234` chỗ — `S1`). *(1 phòng)*
- **Tầng 3**: `D3-301` (`234` chỗ — `S1`), `D3-306` (văn phòng đơn vị đào tạo — `S6`). *(2 phòng)*
- **Tầng 4**: `D3-401` (`234`), `D3-402` (`84`), `D3-403` (`84`), `D3-404` (`84`), `D3-405` (`84` chỗ — `S1`). *(5 phòng)*
- **Tầng 5**: `D3-501` (`234`), `D3-505` (`84`), `D3-506` (`84`), `D3-507` (`120` chỗ — `S1`). *(4 phòng; tổng `14` phòng)*

#### E. `D3-5` — Giảng đường D3-5 (5 tầng)

- **Tầng 1**: `D3,5-101` (`40` chỗ — `S1`). *(1 phòng)*
- **Tầng 2**: `D3,5-201` (`192` chỗ — `S1`, `S2`), `D3,5-203` (`40` chỗ — `S1`). *(2 phòng)*
- **Tầng 3**: `D3,5-301` (`192` chỗ — `S1`). *(1 phòng)*
- **Tầng 4**: `D3,5-401` (`192` chỗ — `S1`). *(1 phòng)*
- **Tầng 5**: `D3,5-501` (`192`), `D3,5-502a` (`54`), `D3,5-503` (`60` chỗ — `S1`). *(3 phòng; tổng `8` phòng)*

#### F. `D5` — Giảng đường D5 (5 tầng)

- **Tầng 1**: `D5-101` (`84`), `D5-102` (`84`), `D5-103` (`144`), `D5-104` (`144`), `D5-105` (`120` chỗ — `S1`). *(5 phòng)*
- **Tầng 2**: `D5-201` (`84`), `D5-202` (`84`), `D5-203` (`144`), `D5-204` (`144`), `D5-205` (`120` chỗ — `S1`). *(5 phòng)*
- **Tầng 3**: Không xuất hiện phòng học công cộng trong `S1` (khu văn phòng/bộ môn/chức năng riêng) — *chưa có dữ liệu phòng xác thực công khai*.
- **Tầng 4**: `D5-403` (`84`), `D5-404` (`84`), `D5-405` (`84`), `D5-406` (`120` chỗ — `S1`). *(4 phòng)*
- **Tầng 5**: `D5-503` (`84`), `D5-504` (`84`), `D5-505` (`84`), `D5-506` (`120` chỗ — `S1`). *(4 phòng; tổng `18` phòng)*

#### G. `D6` — Giảng đường D6 (4 tầng xác thực theo `OSM` và `S1`)

- **Tầng 1**: `D6-101`..`D6-106` (`40` chỗ/phòng), `D6-107` (`112` chỗ — `S1`). *(7 phòng)*
- **Tầng 2**: `D6-205` (`40`), `D6-206` (`40` — `S1`, `S2`), `D6-208` (`198` chỗ — `S1`). *(3 phòng)*
- **Tầng 3**: `D6-301` (`40`), `D6-302` (`56`), `D6-303` (`56`), `D6-304` (`40`), `D6-305` (`40`), `D6-306` (`198` chỗ — `S1`), `D6-309` (phòng thi ĐTVT — `S2`). *(7 phòng)*
- **Tầng 4**: `D6-403`, `D6-404`, `D6-405` (`40` chỗ/phòng — `S1`). *(3 phòng; tổng `20` phòng)*

#### H. `D7` — Giảng đường D7 (5 tầng)

- **Tầng 1**: `D7-102` (`172`), `D7-103` (`96`), `D7-106` (`30`), `D7-107` (`45` chỗ — `S1`). *(4 phòng)*
- **Tầng 2**: `D7-201` (phòng hội thảo/đào tạo — `S8`), `D7-204` (`48`), `D7-206` (`60` chỗ — `S1`). *(3 phòng)*
- **Tầng 3**: `D7-301` (`72`), `D7-302` (`72`), `D7-303` (`84`), `D7-304` (`88`), `D7-305` (`42`), `D7-306` (`60`), `D7-307` (`45` chỗ — `S1`). *(7 phòng)*
- **Tầng 4**: `D7-401A` (`48`), `D7-404` (`50`), `D7-405` (`50` chỗ — `S1`). *(3 phòng)*
- **Tầng 5**: `D7-500` (`33`), `D7-501A` (`42`), `D7-501B` (`72`), `D7-502A` (`48`), `D7-502B` (`72`), `D7-503A` (`48`), `D7-503B` (`72`), `D7-504` (`60`), `D7-505` (`60` chỗ — `S1`). *(9 phòng; tổng `26` phòng)*

#### I. `D8` — Tòa nhà D8 (Công nghệ cao, 11 tầng)

- **Tầng 1**: Sảnh, hội trường và khu thực hành/trưng bày — *chưa có dữ liệu phòng xác thực công khai*.
- **Tầng 2**: `D8-201` (vẽ, `40`), `D8-202` (`80`), `D8-203` (vẽ, `40`), `D8-205` (vẽ, `40`), `D8-206` (`88`), `D8-207` (vẽ, `40`), `D8-208` (`88` chỗ — `S1`). *(7 phòng)*
- **Tầng 3**: `D8-301` (`40`), `D8-302` (`88`), `D8-303` (`40`), `D8-304` (`88`), `D8-305` (`40`), `D8-306` (`88`), `D8-307` (`40`), `D8-309` (`40`), `D8-311` (`40` chỗ — `S1`). *(9 phòng)*
- **Tầng 4**: `D8-401` (`40`), `D8-402` (`60`), `D8-403` (`88`), `D8-404` (phòng nghỉ `57.8 m2`, không ghi sức chứa giảng dạy trong `S1`), `D8-405` (`88`), `D8-406` (`88`), `D8-407` (`40`), `D8-408` (`88` chỗ — `S1`). *(8 phòng)*
- **Tầng 5**: `D8-501` (`40`), `D8-502` (`80`), `D8-503` (`80`), `D8-504` (`80`), `D8-505` (`80`), `D8-506` (`88`), `D8-507` (`40` chỗ — `S1`). *(7 phòng)*
- **Tầng 6–11**: Khối văn phòng trường và phòng thí nghiệm chuyên sâu (`D8-706` Văn phòng Trường Vật liệu SMSE tại tầng 7 — `S6`); tầng 6, 8, 9, 10, 11 chưa có danh mục mã phòng công cộng xác thực. *(1 phòng xác thực tại tầng 7; tổng `32` phòng)*

#### J. `B1` — Tòa nhà B1 (SoICT, 10 tầng)

- **Tầng 1**: Sảnh đón tiếp và phòng thí nghiệm/thực hành — *chưa có dữ liệu phòng xác thực công khai*.
- **Tầng 2**: `B1-201` (`66`), `B1-202` (`70`), `B1-203` (`71`), `B1-204` (`72`), `B1-205` (`144` chỗ — `S1`). *(5 phòng)*
- **Tầng 3**: `B1-301a` (`48`), `B1-301b` (`36`), `B1-302a` (`48`), `B1-302b` (`34`), `B1-303a` (`48`), `B1-303b` (`36`), `B1-304` (`44` chỗ — `S1`), cùng `B1-Hội trường` (`400 m2`, `350` chỗ — `S1`, gắn vào khối podium tầng 3 hoặc ghi nhận tầng 3 theo cụm giảng đường lớn). *(8 phòng)*
- **Tầng 4**: `B1-407B` (Trung tâm ĐMST & Thực tập doanh nghiệp — `S8`), `B1-409` (Phòng trực cố vấn học tập — `S8`). *(2 phòng)*
- **Tầng 5**: `B1-504` (Không gian đào tạo `HUST-NAVER AI Space` — `S8`), `B1-505` (Văn phòng Trường CNTT&TT SoICT — `S6`, `S8`). *(2 phòng)*
- **Tầng 6–9**: Phòng bộ môn, trực CVHT và PTN: `B1-601` (T6), `B1-704` (T7), `B1-801`, `B1-803` (T8), `B1-901` (T9) (`S8`). *(5 phòng)*
- **Tầng 10**: Trung tâm Nghiên cứu Quốc tế về Trí tuệ nhân tạo (`BK.AI` — `S8`), chưa có mã phòng số hóa công khai. *(Tổng `22` phòng)*

#### K. Tóm Lược Chức Năng 4 Tòa PowerLink (Đã Seed Đủ 127 Phòng Ở `V2` + `V22`)

- **`D9` (5 tầng, 37 phòng)**: T1 quầy `D9-T1` + giảng đường `D9-101..107`; T2–T5 giảng đường tầng bậc và phòng học `D9-201..508` (`S1`).
- **`D4` (5 tầng, 28 phòng)**: T1 quầy `D4-T1` + phòng học `D4-102..105`; T2 văn phòng Khoa Ngoại ngữ (`D4-203`, `D4-209`) + `D4-201`; T3–T5 phòng học 40–48 chỗ `D4-301..505` (`S1`).
- **`TC` (5 tầng, 43 phòng)**: T1 quầy `TC-T1` + văn phòng Trung tâm ĐTLT & lab Viện Dệt may; T2–T5 giảng đường và phòng học `TC-204..513` (`S1`, `S2`).
- **`TQB` (10 tầng, 19 phòng)**: T1–T2 mượn/trả giáo trình và kho mở; T3–T5 quầy `TQB-T3`, `TQB-T4` + phòng tự học/đọc mở/học nhóm `TQB-301..526` (`S12`); T6–T8 Design Factory (`S12`) & viện nghiên cứu (`609`, `618`, `817` — `S7`); T9–T10 văn phòng nghiên cứu (`905A` — `S3`) và tầng kỹ thuật.

*(Chú thích tính tổng: `32 (C1) + 5 (C2) + 6 (C7) + 14 (D3) + 8 (D3-5) + 18 (D5) + 20 (D6) + 26 (D7) + 32 (D8) + 22 (B1) = 183` phòng ngữ cảnh xác thực; cộng `127` phòng PowerLink = `310` phòng có nguồn xác thực trên toàn 14 tòa.)*

---

## 3. Địa Giới Khuôn Viên Thực Tế, 3 Cổng Chính & Cảnh Quan 3D (T3a)

Đối chiếu từ OpenStreetMap `relation/16092230` (`S11`, hệ quy chiếu `1 unit = 6.0 m`, gốc tại tâm khuôn viên quanh `TQB (-13.3, 3.9)` trong `hustCampusLayout.ts`):

1. **Phân khu địa giới khuôn viên (`4` khối đa giác thực tế trong OSM)**:
   - **Khối Trung tâm & Tây (`way 1189683385`)**: Bao gồm `C1, C2, C7, D3, D3-5, D5, D4, D6, D7, D8, D9, TQB`, `Quảng trường C1` và `Hồ Tiền`. Biên Bắc dọc `Đại Cồ Việt` (`z ≈ -51.6`..`-50.8`), biên Tây dọc `Giải Phóng` (`x ≈ -56.56`..`-55.89`), biên Đông dọc `Trần Đại Nghĩa` (`x ≈ +11.9` uốn chéo xuống `(-5.05, +19.86)`), biên Nam ôm quanh khuôn viên `Đại học Xây dựng Hà Nội` (`way 217338578` ở `x ≈ -57.2..-5.0, z ≈ +10.6..+43.4`).
   - **Khối Đông `B1` (`way 1189683387`)**: Nằm giữa `Trần Đại Nghĩa` (`x ≈ +15.4..+16.4`) và `Tạ Quang Bửu` (`x ≈ +34.3..+40.3`).
   - **Khối Đông Nam `TC` (`way 1189683393`)**: Nằm tại góc `94A Lê Thanh Nghị` (`x ≈ +19.9..+52.0, z ≈ +13.6..+48.5`), ôm theo dải `Lê Thanh Nghị` và `Trần Đại Nghĩa`.
   - **Khối Sân vận động (`way 210721031`)**: Nằm ở góc Đông Nam (`x ≈ +34.4..+68.8, z ≈ +28.5..+63.8`), xoay `~42 độ` song song với trục `Lê Thanh Nghị`.
2. **Vị trí xác thực của 3 cổng chính (`HUST_GATES` trong `hustCampusLayout.ts`)**:
   - **`Cổng Parabol` (`parabol-gate`)**: Trên đường `Giải Phóng` gần nút `NODE 11101880656 / 11179121096` (`x ≈ -56.5, z ≈ -7.6`). Sau đợt di dời tháng 12/2026 (`S13`), vòm Parabol nằm lùi vào trong khuôn viên `~20 m` (`~3.3` đơn vị 3D) tại `[-53.5, -6.8]`, mở ra trục đi bộ về `D4–D6–D8` và `Hồ Tiền`. Hàng rào dọc `Giải Phóng` cần có khoảng hở cổng đúng tại vùng `z ∈ [-10.0, -4.5]` để không cắt ngang vòm và lối xe.
   - **`Cổng Chính Số 1 Đại Cồ Việt` (`main-gate-1`)**: Tại mặt tiền Bắc trên `Đại Cồ Việt` đối diện Công viên Thống Nhất (`[-30.5, -52.5]`), thẳng trục chính vào `Quảng trường C1` và `Tòa nhà C1`; hai bên có nút giao thông kiểm soát vào/ra theo OSM (`NODE 7984241342` tại `x ≈ -38.6` và `NODE 7984241345` tại `x ≈ -22.7`). Hàng rào Bắc mở rộng tương ứng trục cổng `x ∈ [-35.5, -25.5]`.
   - **`Cổng Trần Đại Nghĩa` (`tdn-gate`)**: Trên mặt phố `Trần Đại Nghĩa` tại `[+11.0, -6.5]`, nằm ngay trên rìa Đông của `way 1189683385` (`x ≈ +11.9, z ≈ -9.0..-4.9`), kết nối khu giảng đường `D3/D5/D7/C7` với nhánh `B1` và khu KTX Bách khoa (`B10`, `NODE 7056058616`).
3. **Cảnh quan trọng điểm & mặt đường**:
   - **`Quảng trường C1` (`way 1219188529`)**: Tâm `[-30.6, -29.4]`, phía Nam `C1`, có đài phun nước trung tâm (`way 858177153`), lối dạo đá phiến đồng tâm/hướng tâm (không dùng họa tiết caro/lưới vuông theo Rule 06).
   - **`Hồ Tiền` (`way 136161119`)**: Tâm `[-26.8, +10.1]`, giữa cụm `D6/D8` và `TQB/D9`, có kè đá bậc và đường dạo ven hồ.
   - **`Sân vận động Bách Khoa` (`rel 14473468`)**: Tâm `[+51.3, +45.2]`, xoay `+42 độ` theo `Lê Thanh Nghị`, gồm sân cỏ, đường chạy và khán đài phía Tây Bắc.

---

## 4. Nghiên Cứu Chuẩn Ngành Cho AI Agent & Màn Hình QR Ngân Hàng (T5e & T6d)

### 4.1. Ngăn Rò Rỉ Tên Công Cụ & Ép Tra Cứu Trực Tiếp Trong Agent (`T5e`)

| Nguồn uy tín | Ngày cập nhật / phát hành | Khuyến nghị kỹ thuật tổng hợp | Áp dụng cho PowerLink (`T5`) |
| --- | --- | --- | --- |
| **Anthropic — Building Effective AI Agents** (`https://www.anthropic.com/research/building-effective-agents`) | `2024-12` (kiểm chứng `2026-12-10`) | Tách biệt rõ lớp điều phối công cụ (`orchestrator`) và lớp ngôn ngữ giao tiếp với người dùng cuối; kiểm soát nghiêm dữ liệu trả về từ công cụ trước khi sinh câu trả lời tự nhiên. | Tách bước gọi tool nội bộ khỏi nội dung hiển thị chat; không cho phép lời thoại trần thuật kế hoạch gọi hàm. |
| **Anthropic Claude Docs — Tool Use Overview** (`https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview`) | `2026` (kiểm chứng `2026-12-10`) | Chỉ định rõ chính sách gọi công cụ trong `system prompt`, trả lỗi/dữ liệu có cấu trúc gọn nhẹ, tránh mô tả tên hàm hay tham số nội bộ cho người dùng. | Cấm tuyệt đối nhắc tên công cụ trong `build_system_prompt()`, dùng bộ lọc làm sạch hậu xử lý cho chuỗi tên hàm hoặc cú pháp pseudo-call. |
| **OpenAI API Docs — Function Calling Guide** (`https://developers.openai.com/api/docs/guides/function-calling`) | `2026` (kiểm chứng `2026-12-10`) | Với truy vấn đọc trạng thái thực tế (đơn hàng/giữ chỗ/tồn kho), phải bắt buộc hoặc định tuyến gọi tool kiểm tra trước khi kết luận; không đoán hoặc hứa sẽ gọi hàm ở lượt sau. | Với intent hỏi trạng thái giữ chỗ/mượn pin/tủ sạc hiện tại, `run_chat` tự động gọi hoặc ép gọi `get_my_lending_status` / `list_counters` trước khi tổng hợp câu trả lời trực tiếp. |
| **LangGraph Docs — Interrupts & Human-in-the-Loop** (`https://docs.langchain.com/oss/python/langgraph/interrupts`) | `2026` (kiểm chứng `2026-12-10`) | Tách thao tác đọc an toàn (chạy ngay) khỏi thao tác ghi có tác động trạng thái (tạm dừng yêu cầu người dùng xác nhận rõ ràng hoặc chỉnh sửa tham số). | Truy vấn trạng thái chạy ngay; hành động tạo giữ chỗ, gia hạn thời gian mượn hoặc hủy giữ chỗ bắt buộc qua bước xác nhận tường minh trên UI. |

### 4.2. Trải Nghiệm Thẻ Preview & Màn Hình QR Kiểu Ngân Hàng (`T6d`)

| Nguồn uy tín | Ngày kiểm chứng | Khuyến nghị UX & Bảo mật tổng hợp | Áp dụng cho PowerLink (`T6`) |
| --- | --- | --- | --- |
| **Vercel AI SDK — Generative User Interfaces** (`https://ai-sdk.dev/docs/ai-sdk-ui/generative-user-interfaces`) | `2026-12-10` | Mô hình LLM chỉ đóng vai trò chọn loại thẻ (`kind`) và mã định danh; giao diện React tự dựng thẻ có kiểu dữ liệu tĩnh (`HOLD_QR`, `LOAN_TIMER`), không render HTML thô từ đầu ra mô hình. | Sự kiện `done` chỉ mang `holdId`/`loanId`, `counterCode`, `expiresAt`, `status` (tuyệt đối không mang `qrToken`/bí mật); client lấy QR qua đường dẫn API đã xác thực sẵn của `HoldQrModal`. |
| **VietQR / NAPAS 247 Dynamic QR UX Patterns** (`https://www.vietqr.io/`) | `2026-12-10` | Màn hình QR ngân hàng chuẩn gồm: vùng quét độ tương phản cao có lề trắng (`quiet zone`), đồng hồ đếm ngược đặt ngay trên khung QR, thanh tiến độ mượt (`transform`/`opacity`), nút `Lưu ảnh QR` và chuyển trạng thái tức thì khi hết hạn hoặc đã xác nhận qua kênh đẩy thời gian thực. | Tái sử dụng `HoldQrModal` để mở màn hình QR cỡ lớn từ thẻ chat; đồng bộ lại thời gian qua `visibilitychange`, nhận cập nhật trạng thái từ SSE hiện có, gắn nhãn vai trò sinh viên (`ROLE_STUDENT` mới thấy thẻ cá nhân). |
| **Cải tiến giá trị cao đề xuất cho `T6d`** | `2026-12-10` | Chip gợi ý câu hỏi tiếp theo sau câu trả lời, thẻ nhắc trước khi hết hạn `10` phút cho lượt mượn `2` giờ, thao tác `+30m` / `+60m` giữ bước xác nhận tường minh, trạng thái rỗng/lỗi thân thiện và streaming không gây nhảy bố cục (`CLS <= 0.05`). | Bám sát giới hạn `no raw HTML`, chỉ dùng liên kết cùng nguồn (`same-origin allowlist`) và chỉ hiển thị cho phiên đã đăng nhập. |
