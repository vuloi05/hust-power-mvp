-- PowerLink V24 Seed Migration (DML ONLY, zero DDL)
-- Round 27: Fix D6 floor_count=4, seed all 86 building_floors rows across 14 buildings,
-- and seed 183 verified view-only rooms across the 10 contextual buildings (0 desks/ports).

-- 1. Correct D6 floor_count to 4 (verified by OSM way 158465678, S1, and hustCampusLayout.ts).
UPDATE buildings
SET floor_count = 4,
    height = 4.0
WHERE code = 'D6';

-- 2. Seed all 86 building_floors rows across 14 HUST buildings.
INSERT INTO building_floors (
    building_id, floor_number, function_code,
    label_vi, label_en, label_ja,
    has_verified_rooms,
    verification_note_vi, verification_note_en, verification_note_ja
)
SELECT b.id, f.floor_number, f.function_code,
       f.label_vi, f.label_en, f.label_ja,
       f.has_verified_rooms,
       f.verification_note_vi, f.verification_note_en, f.verification_note_ja
FROM (
    VALUES
        -- D9 (5 floors, PowerLink)
        ('D9', 1, 'LENDING_COUNTER', 'Quầy D9-T1 & Giảng đường tầng 1', 'D9-T1 Counter & Floor 1 Lecture Halls', 'D9-T1貸出カウンター・1階講義室', TRUE, NULL, NULL, NULL),
        ('D9', 2, 'LECTURE', 'Phòng học & Giảng đường tầng 2', 'Floor 2 Classrooms & Lecture Halls', '2階講義室・教室', TRUE, NULL, NULL, NULL),
        ('D9', 3, 'LECTURE', 'Giảng đường & Phòng học tầng 3', 'Floor 3 Lecture Halls & Classrooms', '3階講義室・教室', TRUE, NULL, NULL, NULL),
        ('D9', 4, 'LECTURE', 'Giảng đường bậc & Phòng học tầng 4', 'Floor 4 Tiered Halls & Classrooms', '4階階段講義室・教室', TRUE, NULL, NULL, NULL),
        ('D9', 5, 'LECTURE', 'Giảng đường bậc & Phòng học tầng 5', 'Floor 5 Tiered Halls & Classrooms', '5階階段講義室・教室', TRUE, NULL, NULL, NULL),

        -- D4 (5 floors, PowerLink)
        ('D4', 1, 'LENDING_COUNTER', 'Quầy D4-T1 & Phòng học tầng 1', 'D4-T1 Counter & Floor 1 Classrooms', 'D4-T1貸出カウンター・1階教室', TRUE, NULL, NULL, NULL),
        ('D4', 2, 'MIXED_ACADEMIC', 'Văn phòng Khoa & Phòng học tầng 2', 'Faculty Offices & Floor 2 Classrooms', '学部事務室・2階教室', TRUE, NULL, NULL, NULL),
        ('D4', 3, 'LECTURE', 'Phòng học tầng 3', 'Floor 3 Classrooms', '3階教室', TRUE, NULL, NULL, NULL),
        ('D4', 4, 'LECTURE', 'Phòng học tầng 4', 'Floor 4 Classrooms', '4階教室', TRUE, NULL, NULL, NULL),
        ('D4', 5, 'LECTURE', 'Phòng học tầng 5', 'Floor 5 Classrooms', '5階教室', TRUE, NULL, NULL, NULL),

        -- TC (5 floors, PowerLink)
        ('TC', 1, 'LENDING_COUNTER', 'Quầy TC-T1, Trung tâm ĐTLT & Lab', 'TC-T1 Counter, Continuing Ed & Labs', 'TC-T1カウンター・生涯教育事務・研究室', FALSE,
         'Tầng 1 bố trí quầy mượn và khu văn phòng/xưởng thực hành, chưa có dữ liệu phòng học công khai.',
         'Floor 1 houses the lending counter and offices/labs; no verified public study room data yet.',
         '1階は貸出カウンターおよび事務・実験室エリアのため、公開学習室データはまだありません。'),
        ('TC', 2, 'LECTURE', 'Giảng đường & Phòng học tầng 2', 'Floor 2 Lecture Halls & Classrooms', '2階講義室・教室', TRUE, NULL, NULL, NULL),
        ('TC', 3, 'LECTURE', 'Giảng đường & Phòng học tầng 3', 'Floor 3 Lecture Halls & Classrooms', '3階講義室・教室', TRUE, NULL, NULL, NULL),
        ('TC', 4, 'LECTURE', 'Giảng đường & Phòng học tầng 4', 'Floor 4 Lecture Halls & Classrooms', '4階講義室・教室', TRUE, NULL, NULL, NULL),
        ('TC', 5, 'LECTURE', 'Giảng đường & Phòng học tầng 5', 'Floor 5 Lecture Halls & Classrooms', '5階講義室・教室', TRUE, NULL, NULL, NULL),

        -- TQB (10 floors, PowerLink)
        ('TQB', 1, 'ADMIN_OFFICE', 'Sảnh, Mượn/Trả giáo trình & Kho mở', 'Lobby, Book Circulation & Open Stacks', 'ロビー・図書貸出返却・開架書庫', FALSE,
         'Chưa có dữ liệu phòng tự học đã xác minh tại tầng 1.', 'No verified room data yet for Floor 1.', '1階の検証済み学習室データはまだありません。'),
        ('TQB', 2, 'LIBRARY_STUDY', 'Kho mở, Lưu trữ & Nghiệp vụ thư viện', 'Open Stacks, Archives & Library Operations', '開架書庫・資料室・図書館業務', FALSE,
         'Chưa có dữ liệu phòng tự học đã xác minh tại tầng 2.', 'No verified room data yet for Floor 2.', '2階の検証済み学習室データはまだありません。'),
        ('TQB', 3, 'LENDING_COUNTER', 'Quầy TQB-T3, Tự học ngoài giờ & Đọc luận văn', 'TQB-T3 Counter, Self-Study & Thesis Reading', 'TQB-T3カウンター・自習室・論文閲覧室', TRUE, NULL, NULL, NULL),
        ('TQB', 4, 'LENDING_COUNTER', 'Quầy TQB-T4, Tự học & Phòng đọc mở', 'TQB-T4 Counter, Self-Study & Open Reading', 'TQB-T4カウンター・自習室・閲覧室', TRUE, NULL, NULL, NULL),
        ('TQB', 5, 'LIBRARY_STUDY', 'Phòng học nhóm P.501–P.508 & Phòng đọc', 'Group Study P.501–P.508 & Reading Rooms', 'グループ学習室P.501〜P.508・閲覧室', TRUE, NULL, NULL, NULL),
        ('TQB', 6, 'LAB_RESEARCH', 'Không gian Sáng tạo Design Factory & Viện nghiên cứu', 'Design Factory & Research Institutes', 'デザインファクトリー・研究部門', FALSE,
         'Tầng 6 thuộc khu nghiên cứu/Design Factory, chưa có dữ liệu phòng học công khai.',
         'Floor 6 houses Design Factory and research offices; no verified public room data yet.',
         '6階はデザインファクトリー・研究施設のため、公開学習室データはまだありません。'),
        ('TQB', 7, 'LAB_RESEARCH', 'Không gian Sáng tạo Design Factory', 'Design Factory Collaborative Zone', 'デザインファクトリー協働エリア', FALSE,
         'Tầng 7 thuộc khu Design Factory, chưa có dữ liệu phòng học công khai.',
         'Floor 7 belongs to Design Factory; no verified public room data yet.',
         '7階はデザインファクトリーエリアのため、公開学習室データはまだありません。'),
        ('TQB', 8, 'LAB_RESEARCH', 'Design Factory & Viện nghiên cứu liên ngành', 'Design Factory & Interdisciplinary Institutes', 'デザインファクトリー・学際研究機関', FALSE,
         'Tầng 8 thuộc khu nghiên cứu, chưa có dữ liệu phòng học công khai.',
         'Floor 8 houses research institutes; no verified public room data yet.',
         '8階は研究機関エリアのため、公開学習室データはまだありません。'),
        ('TQB', 9, 'ADMIN_OFFICE', 'Văn phòng nghiên cứu & Lưu trữ', 'Research Offices & Archives', '研究室事務・書庫', FALSE,
         'Chưa có dữ liệu phòng học đã xác minh tại tầng 9.', 'No verified room data yet for Floor 9.', '9階の検証済み部屋データはまだありません。'),
        ('TQB', 10, 'UNVERIFIED', 'Khu kỹ thuật & Văn phòng tầng mái', 'Technical & Upper Utility Floor', '設備・管理階', FALSE,
         'Chưa có dữ liệu phòng đã xác minh tại tầng 10.', 'No verified room data yet for Floor 10.', '10階の検証済み部屋データはまだありません。'),

        -- C1 (4 floors, view-only)
        ('C1', 1, 'ADMIN_OFFICE', 'Tiếp nhận sinh viên & Ban chức năng', 'Student Services & Functional Offices', '学生支援・本部機能事務室', TRUE, NULL, NULL, NULL),
        ('C1', 2, 'ADMIN_OFFICE', 'Ban Giám đốc & Văn phòng Đảng ủy/Tổ chức', 'Presidency Board & University Offices', '学長室・総務人事事務室', TRUE, NULL, NULL, NULL),
        ('C1', 3, 'MIXED_ACADEMIC', 'Hội thảo C1-302, Tài chính, ĐBCL & Sau đại học', 'Hall C1-302, Finance, QA & Graduate Offices', 'C1-302講義室・財務・品質保証事務室', TRUE, NULL, NULL, NULL),
        ('C1', 4, 'UNVERIFIED', 'Khối làm việc, lưu trữ & kỹ thuật tầng 4', 'Floor 4 Offices, Archives & Utility', '4階事務・資料・設備エリア', FALSE,
         'Chưa có dữ liệu phòng đã xác minh tại tầng 4.', 'No verified room data yet for Floor 4.', '4階の検証済み部屋データはまだありません。'),

        -- C2 (3 floors, view-only)
        ('C2', 1, 'UNVERIFIED', 'Sảnh đón tiếp & Hạ tầng phụ trợ', 'Main Lobby & Auxiliary Infrastructure', 'ロビー・付属設備エリア', FALSE,
         'Chưa có dữ liệu phòng đã xác minh tại tầng 1.', 'No verified room data yet for Floor 1.', '1階の検証済み部屋データはまだありません。'),
        ('C2', 2, 'AUDITORIUM', 'Hội trường C2 & Văn phòng đoàn thể', 'C2 Auditorium & Student Union Offices', 'C2講堂・学生団体事務室', TRUE, NULL, NULL, NULL),
        ('C2', 3, 'UNVERIFIED', 'Ban công khán đài & Kỹ thuật âm thanh ánh sáng', 'Balcony Seating & AV Control Level', 'バルコニー客席・音響照明制御階', FALSE,
         'Chưa có dữ liệu phòng đã xác minh tại tầng 3.', 'No verified room data yet for Floor 3.', '3階の検証済み部屋データはまだありません。'),

        -- C7 (9 floors, view-only)
        ('C7', 1, 'LAB_RESEARCH', 'Sảnh chính & Khu thực hành Điện - Cơ khí', 'Main Lobby & Electrical/Mechanical Labs', 'メインロビー・電気機械実験エリア', FALSE,
         'Chưa có mã phòng công khai được xác minh tại tầng 1.', 'No verified public room codes yet for Floor 1.', '1階の公開済み検証部屋コードはまだありません。'),
        ('C7', 2, 'LECTURE', 'Giảng đường & Seminar liên ngành', 'Lecture & Interdisciplinary Seminar Floor', '講義・学際セミナー階', TRUE, NULL, NULL, NULL),
        ('C7', 3, 'ADMIN_OFFICE', 'Văn phòng Khoa Ngoại ngữ (SOFL) & Bộ môn', 'SOFL Offices & Academic Units', '外国語学部(SOFL)事務室・研究室', TRUE, NULL, NULL, NULL),
        ('C7', 4, 'LAB_RESEARCH', 'Phòng thí nghiệm chuyên sâu SAHEP (SEEE/SME)', 'SAHEP Specialized Labs (SEEE/SME)', 'SAHEP専門実験室 (SEEE/SME)', FALSE,
         'Khu phòng thí nghiệm chuyên sâu chưa có danh mục mã phòng công khai.', 'Specialized lab zone; no verified public room data yet.', '専門実験エリアのため、公開部屋データはまだありません。'),
        ('C7', 5, 'LAB_RESEARCH', 'Phòng thí nghiệm chuyên sâu SAHEP (SEEE/SME)', 'SAHEP Specialized Labs (SEEE/SME)', 'SAHEP専門実験室 (SEEE/SME)', FALSE,
         'Khu phòng thí nghiệm chuyên sâu chưa có danh mục mã phòng công khai.', 'Specialized lab zone; no verified public room data yet.', '専門実験エリアのため、公開部屋データはまだありません。'),
        ('C7', 6, 'ADMIN_OFFICE', 'Văn phòng Trường Điện-Điện tử (SEEE) & Cơ khí (SME)', 'SEEE & SME School Offices', '電気電子(SEEE)・機械(SME)学部事務室', TRUE, NULL, NULL, NULL),
        ('C7', 7, 'LAB_RESEARCH', 'Phòng thí nghiệm & Bộ môn nghiên cứu', 'Research Labs & Academic Departments', '研究実験室・学科エリア', FALSE,
         'Chưa có dữ liệu phòng đã xác minh tại tầng 7.', 'No verified room data yet for Floor 7.', '7階の検証済み部屋データはまだありません。'),
        ('C7', 8, 'LAB_RESEARCH', 'Phòng thí nghiệm & Phòng họp nghiên cứu', 'Research Labs & Seminar Rooms', '研究実験室・会議エリア', FALSE,
         'Chưa có dữ liệu phòng đã xác minh tại tầng 8.', 'No verified room data yet for Floor 8.', '8階の検証済み部屋データはまだありません。'),
        ('C7', 9, 'UNVERIFIED', 'Tầng kỹ thuật cơ điện đỉnh tháp', 'Top Mechanical & Electrical Utility Level', '最上階設備階', FALSE,
         'Tầng kỹ thuật không có phòng học công khai.', 'Technical utility floor; no verified room data yet.', '設備階のため公開部屋データはありません。'),

        -- D3 (5 floors, view-only)
        ('D3', 1, 'MIXED_ACADEMIC', 'Giảng đường D3-101 & Văn phòng đơn vị đào tạo', 'Hall D3-101 & Academic Unit Office', 'D3-101講義室・事務室', TRUE, NULL, NULL, NULL),
        ('D3', 2, 'LECTURE', 'Giảng đường D3-201', 'Lecture Hall D3-201', 'D3-201講義室', TRUE, NULL, NULL, NULL),
        ('D3', 3, 'MIXED_ACADEMIC', 'Giảng đường D3-301 & Văn phòng đơn vị đào tạo', 'Hall D3-301 & Academic Unit Office', 'D3-301講義室・事務室', TRUE, NULL, NULL, NULL),
        ('D3', 4, 'LECTURE', 'Giảng đường & Phòng học tầng 4', 'Floor 4 Lecture Halls & Classrooms', '4階講義室・教室', TRUE, NULL, NULL, NULL),
        ('D3', 5, 'LECTURE', 'Giảng đường & Phòng học tầng 5', 'Floor 5 Lecture Halls & Classrooms', '5階講義室・教室', TRUE, NULL, NULL, NULL),

        -- D3-5 (5 floors, view-only)
        ('D3-5', 1, 'LECTURE', 'Phòng học tầng 1', 'Floor 1 Classrooms', '1階教室', TRUE, NULL, NULL, NULL),
        ('D3-5', 2, 'LECTURE', 'Giảng đường D3,5-201 & Phòng học tầng 2', 'Hall D3,5-201 & Floor 2 Classrooms', 'D3,5-201講義室・2階教室', TRUE, NULL, NULL, NULL),
        ('D3-5', 3, 'LECTURE', 'Giảng đường tầng 3', 'Floor 3 Lecture Hall', '3階講義室', TRUE, NULL, NULL, NULL),
        ('D3-5', 4, 'LECTURE', 'Giảng đường tầng 4', 'Floor 4 Lecture Hall', '4階講義室', TRUE, NULL, NULL, NULL),
        ('D3-5', 5, 'LECTURE', 'Giảng đường & Phòng học tầng 5', 'Floor 5 Lecture Hall & Classrooms', '5階講義室・教室', TRUE, NULL, NULL, NULL),

        -- D5 (5 floors, view-only)
        ('D5', 1, 'LECTURE', 'Giảng đường & Phòng học tầng 1', 'Floor 1 Lecture Halls & Classrooms', '1階講義室・教室', TRUE, NULL, NULL, NULL),
        ('D5', 2, 'LECTURE', 'Giảng đường & Phòng học tầng 2', 'Floor 2 Lecture Halls & Classrooms', '2階講義室・教室', TRUE, NULL, NULL, NULL),
        ('D5', 3, 'ADMIN_OFFICE', 'Khu văn phòng & Bộ môn chuyên môn', 'Faculty Offices & Department Units', '事務室・学科研究室エリア', FALSE,
         'Tầng 3 không có phòng học công cộng trong thống kê kiểm định.', 'No verified public classroom data yet for Floor 3.', '3階の公開講義室データはまだありません。'),
        ('D5', 4, 'LECTURE', 'Giảng đường & Phòng học tầng 4', 'Floor 4 Lecture Halls & Classrooms', '4階講義室・教室', TRUE, NULL, NULL, NULL),
        ('D5', 5, 'LECTURE', 'Giảng đường & Phòng học tầng 5', 'Floor 5 Lecture Halls & Classrooms', '5階講義室・教室', TRUE, NULL, NULL, NULL),

        -- D6 (4 floors, view-only)
        ('D6', 1, 'LECTURE', 'Phòng học & Giảng đường tầng 1', 'Floor 1 Classrooms & Lecture Hall', '1階教室・講義室', TRUE, NULL, NULL, NULL),
        ('D6', 2, 'LECTURE', 'Phòng học & Giảng đường tầng 2', 'Floor 2 Classrooms & Lecture Hall', '2階教室・講義室', TRUE, NULL, NULL, NULL),
        ('D6', 3, 'LECTURE', 'Phòng học, Giảng đường & Phòng thi tầng 3', 'Floor 3 Classrooms, Lecture Hall & Exam Room', '3階教室・講義室', TRUE, NULL, NULL, NULL),
        ('D6', 4, 'LECTURE', 'Phòng học tầng 4', 'Floor 4 Classrooms', '4階教室', TRUE, NULL, NULL, NULL),

        -- D7 (5 floors, view-only)
        ('D7', 1, 'LECTURE', 'Giảng đường & Phòng học tầng 1', 'Floor 1 Lecture Hall & Classrooms', '1階講義室・教室', TRUE, NULL, NULL, NULL),
        ('D7', 2, 'MIXED_ACADEMIC', 'Phòng hội thảo & Phòng học tầng 2', 'Seminar & Floor 2 Classrooms', '2階セミナー・教室', TRUE, NULL, NULL, NULL),
        ('D7', 3, 'LECTURE', 'Phòng học tầng 3', 'Floor 3 Classrooms', '3階教室', TRUE, NULL, NULL, NULL),
        ('D7', 4, 'LECTURE', 'Phòng học tầng 4', 'Floor 4 Classrooms', '4階教室', TRUE, NULL, NULL, NULL),
        ('D7', 5, 'LECTURE', 'Phòng học tầng 5', 'Floor 5 Classrooms', '5階教室', TRUE, NULL, NULL, NULL),

        -- D8 (11 floors, view-only)
        ('D8', 1, 'UNVERIFIED', 'Sảnh chính & Khu thực hành tầng 1', 'Floor 1 Lobby & Practical Zone', '1階ロビー・実習エリア', FALSE,
         'Chưa có dữ liệu phòng đã xác minh tại tầng 1.', 'No verified room data yet for Floor 1.', '1階の検証済み部屋データはまだありません。'),
        ('D8', 2, 'LECTURE', 'Phòng vẽ kỹ thuật & Phòng học tầng 2', 'Drafting & Classrooms Floor 2', '2階製図室・教室', TRUE, NULL, NULL, NULL),
        ('D8', 3, 'LECTURE', 'Phòng học tầng 3', 'Floor 3 Classrooms', '3階教室', TRUE, NULL, NULL, NULL),
        ('D8', 4, 'MIXED_ACADEMIC', 'Phòng học & Phòng nghỉ giảng viên tầng 4', 'Floor 4 Classrooms & Faculty Lounge', '4階教室・教員休憩室', TRUE, NULL, NULL, NULL),
        ('D8', 5, 'LECTURE', 'Phòng học tầng 5', 'Floor 5 Classrooms', '5階教室', TRUE, NULL, NULL, NULL),
        ('D8', 6, 'LAB_RESEARCH', 'Phòng thí nghiệm & Bộ môn chuyên sâu', 'Specialized Labs & Departments', '専門実験室・学科エリア', FALSE,
         'Chưa có dữ liệu phòng công khai được xác minh tại tầng 6.', 'No verified room data yet for Floor 6.', '6階の検証済み部屋データはまだありません。'),
        ('D8', 7, 'ADMIN_OFFICE', 'Văn phòng Trường Vật liệu (SMSE)', 'School of Materials Science & Engineering Office', '材料科学技術学部(SMSE)事務室', TRUE, NULL, NULL, NULL),
        ('D8', 8, 'LAB_RESEARCH', 'Phòng thí nghiệm & Nghiên cứu tầng 8', 'Floor 8 Labs & Research', '8階研究実験室', FALSE,
         'Chưa có dữ liệu phòng công khai được xác minh tại tầng 8.', 'No verified room data yet for Floor 8.', '8階の検証済み部屋データはまだありません。'),
        ('D8', 9, 'LAB_RESEARCH', 'Phòng thí nghiệm & Nghiên cứu tầng 9', 'Floor 9 Labs & Research', '9階研究実験室', FALSE,
         'Chưa có dữ liệu phòng công khai được xác minh tại tầng 9.', 'No verified room data yet for Floor 9.', '9階の検証済み部屋データはまだありません。'),
        ('D8', 10, 'LAB_RESEARCH', 'Phòng thí nghiệm & Nghiên cứu tầng 10', 'Floor 10 Labs & Research', '10階研究実験室', FALSE,
         'Chưa có dữ liệu phòng công khai được xác minh tại tầng 10.', 'No verified room data yet for Floor 10.', '10階の検証済み部屋データはまだありません。'),
        ('D8', 11, 'UNVERIFIED', 'Khu nghiên cứu & Kỹ thuật tầng 11', 'Floor 11 Research & Utility', '11階研究・設備エリア', FALSE,
         'Chưa có dữ liệu phòng công khai được xác minh tại tầng 11.', 'No verified room data yet for Floor 11.', '11階の検証済み部屋データはまだありません。'),

        -- B1 (10 floors, view-only)
        ('B1', 1, 'UNVERIFIED', 'Sảnh đón tiếp & Khu thực hành tầng 1', 'Floor 1 Lobby & Practical Labs', '1階ロビー・実習室', FALSE,
         'Chưa có dữ liệu phòng đã xác minh tại tầng 1.', 'No verified room data yet for Floor 1.', '1階の検証済み部屋データはまだありません。'),
        ('B1', 2, 'LECTURE', 'Phòng học & Giảng đường tầng 2', 'Floor 2 Classrooms & Lecture Hall', '2階教室・講義室', TRUE, NULL, NULL, NULL),
        ('B1', 3, 'MIXED_ACADEMIC', 'Phòng học tầng 3 & Hội trường B1', 'Floor 3 Classrooms & B1 Auditorium', '3階教室・B1講堂', TRUE, NULL, NULL, NULL),
        ('B1', 4, 'ADMIN_OFFICE', 'Trung tâm ĐMST & Trực Cố vấn học tập', 'Innovation Center & Academic Advising', 'イノベーションセンター・学習相談室', TRUE, NULL, NULL, NULL),
        ('B1', 5, 'MIXED_ACADEMIC', 'HUST-NAVER AI Space & Văn phòng SoICT', 'HUST-NAVER AI Space & SoICT Office', 'HUST-NAVER AI Space・SoICT事務室', TRUE, NULL, NULL, NULL),
        ('B1', 6, 'LAB_RESEARCH', 'Phòng bộ môn & Thí nghiệm tầng 6', 'Floor 6 Department & Lab Rooms', '6階学科・実験室', TRUE, NULL, NULL, NULL),
        ('B1', 7, 'LAB_RESEARCH', 'Phòng bộ môn & Thí nghiệm tầng 7', 'Floor 7 Department & Lab Rooms', '7階学科・実験室', TRUE, NULL, NULL, NULL),
        ('B1', 8, 'LAB_RESEARCH', 'Phòng bộ môn & Nghiên cứu tầng 8', 'Floor 8 Department & Research Rooms', '8階学科・研究室', TRUE, NULL, NULL, NULL),
        ('B1', 9, 'LAB_RESEARCH', 'Phòng bộ môn & Nghiên cứu tầng 9', 'Floor 9 Department & Research Rooms', '9階学科・研究室', TRUE, NULL, NULL, NULL),
        ('B1', 10, 'LAB_RESEARCH', 'Trung tâm Nghiên cứu Quốc tế BK.AI', 'BK.AI International Research Center', 'BK.AI国際研究センター', FALSE,
         'Tầng 10 đặt trung tâm BK.AI, chưa có mã phòng số hóa công khai.', 'BK.AI center floor; no verified public room code yet.', '10階はBK.AIセンターのため公開部屋コードはまだありません。')
) AS f(
    building_code, floor_number, function_code,
    label_vi, label_en, label_ja,
    has_verified_rooms,
    verification_note_vi, verification_note_en, verification_note_ja
)
JOIN buildings b ON b.code = f.building_code
ON CONFLICT (building_id, floor_number) DO NOTHING;

-- 3. Seed 183 verified view-only rooms across the 10 contextual buildings.
-- view_only = TRUE, is_estimated = TRUE, 0 desks, 0 outlet_ports.
INSERT INTO rooms (
    building_id, code, name_vi, name_en, name_ja, floor_number,
    room_profile, capacity_seats, layout_width, layout_height, noise_level, has_near_window,
    is_estimated, view_only, source_ref
)
SELECT b.id, r.code, r.name_vi, r.name_en, r.name_ja, r.floor_number,
       r.room_profile, r.capacity_seats, r.layout_width, r.layout_height, r.noise_level, r.has_near_window,
       TRUE, TRUE, r.source_ref
FROM (
    VALUES
        -- C1 (32 rooms: F1 14, F2 6, F3 12)
        ('C1', 'C1-101', 'Phòng C1-101 (Ban CTSV)', 'Room C1-101 (Student Affairs)', 'C1-101室（学生部）', 1, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S3,S4'),
        ('C1', 'C1-102', 'Phòng C1-102 (Ban CTSV)', 'Room C1-102 (Student Affairs)', 'C1-102室（学生部）', 1, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S3,S4'),
        ('C1', 'C1-103', 'Phòng C1-103 (Ban CTSV)', 'Room C1-103 (Student Affairs)', 'C1-103室（学生部）', 1, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S4'),
        ('C1', 'C1-105', 'Phòng C1-105 (Ban CTSV)', 'Room C1-105 (Student Affairs)', 'C1-105室（学生部）', 1, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S4'),
        ('C1', 'C1-106', 'Phòng C1-106 (Ban Đào tạo)', 'Room C1-106 (Academic Affairs)', 'C1-106室（教務部）', 1, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S4'),
        ('C1', 'C1-107', 'Phòng C1-107 (Ban Đào tạo)', 'Room C1-107 (Academic Affairs)', 'C1-107室（教務部）', 1, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S4'),
        ('C1', 'C1-108', 'Phòng C1-108 (Ban Đào tạo)', 'Room C1-108 (Academic Affairs)', 'C1-108室（教務部）', 1, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S4'),
        ('C1', 'C1-109', 'Phòng C1-109 (Ban Đào tạo)', 'Room C1-109 (Academic Affairs)', 'C1-109室（教務部）', 1, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S3,S4'),
        ('C1', 'C1-110', 'Phòng C1-110 (Ban Đào tạo)', 'Room C1-110 (Academic Affairs)', 'C1-110室（教務部）', 1, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S3,S4'),
        ('C1', 'C1-113', 'Phòng C1-113 (Văn thư)', 'Room C1-113 (Records Office)', 'C1-113室（文書課）', 1, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S3,S4'),
        ('C1', 'C1-114', 'Phòng C1-114 (Văn phòng & Công đoàn)', 'Room C1-114 (Admin & Union)', 'C1-114室（事務局・組合）', 1, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S4'),
        ('C1', 'C1-118', 'Phòng C1-118 (Hợp tác đối ngoại)', 'Room C1-118 (External Affairs)', 'C1-118室（対外協力）', 1, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S3'),
        ('C1', 'C1-120', 'Phòng C1-120 (Ban CSVC)', 'Room C1-120 (Facilities)', 'C1-120室（施設部）', 1, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S3'),
        ('C1', 'C1-121', 'Phòng C1-121 (Ban CSVC)', 'Room C1-121 (Facilities)', 'C1-121室（施設部）', 1, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S3'),
        ('C1', 'C1-201', 'Phòng C1-201 (Xúc tiến đầu tư)', 'Room C1-201 (Investment & Infra)', 'C1-201室（投資基盤部）', 2, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S3'),
        ('C1', 'C1-204', 'Phòng C1-204 (Tổ chức - Nhân sự)', 'Room C1-204 (HR Office)', 'C1-204室（人事部）', 2, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S3'),
        ('C1', 'C1-217', 'Phòng C1-217 (Văn phòng Đại học)', 'Room C1-217 (University Office)', 'C1-217室（大学事務局）', 2, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S4'),
        ('C1', 'C1-218', 'Phòng C1-218 (Văn phòng Ban Giám đốc)', 'Room C1-218 (Presidency Office)', 'C1-218室（学長事務局）', 2, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S3,S4'),
        ('C1', 'C1-219', 'Phòng C1-219 (Văn phòng Đại học)', 'Room C1-219 (University Office)', 'C1-219室（大学事務局）', 2, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S4'),
        ('C1', 'C1-225', 'Phòng C1-225 (Văn phòng Đảng ủy)', 'Room C1-225 (Party Office)', 'C1-225室（党委員会室）', 2, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S3,S4'),
        ('C1', 'C1-302', 'Giảng đường C1-302', 'Hall C1-302', 'C1-302講義室', 3, 'LECTURE_TIERED', 225, 4.0, 7.0, 'MODERATE', TRUE, 'S1'),
        ('C1', 'C1-304', 'Phòng C1-304 (Tài chính - Kế hoạch)', 'Room C1-304 (Finance & Planning)', 'C1-304室（財務計画部）', 3, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S3'),
        ('C1', 'C1-305', 'Phòng C1-305 (Tài chính - Kế hoạch)', 'Room C1-305 (Finance & Planning)', 'C1-305室（財務計画部）', 3, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S3'),
        ('C1', 'C1-306', 'Phòng C1-306 (Tài chính - Kế hoạch)', 'Room C1-306 (Finance & Planning)', 'C1-306室（財務計画部）', 3, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S3'),
        ('C1', 'C1-307', 'Phòng C1-307 (Tài chính - Kế hoạch)', 'Room C1-307 (Finance & Planning)', 'C1-307室（財務計画部）', 3, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S3'),
        ('C1', 'C1-309', 'Phòng C1-309 (Ban KH&CN)', 'Room C1-309 (Science & Tech)', 'C1-309室（科学技術部）', 3, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S3'),
        ('C1', 'C1-310', 'Phòng C1-310 (Ban KH&CN)', 'Room C1-310 (Science & Tech)', 'C1-310室（科学技術部）', 3, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S3'),
        ('C1', 'C1-313', 'Phòng C1-313 (Ban Quản lý chất lượng)', 'Room C1-313 (Quality Assurance)', 'C1-313室（品質保証部）', 3, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S3'),
        ('C1', 'C1-314', 'Phòng C1-314 (Ban Quản lý chất lượng)', 'Room C1-314 (Quality Assurance)', 'C1-314室（品質保証部）', 3, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S3'),
        ('C1', 'C1-315', 'Phòng C1-315 (Ban Quản lý chất lượng)', 'Room C1-315 (Quality Assurance)', 'C1-315室（品質保証部）', 3, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S3'),
        ('C1', 'C1-317', 'Phòng C1-317 (Pháp chế)', 'Room C1-317 (Legal Affairs)', 'C1-317室（法務室）', 3, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S3,S4'),
        ('C1', 'C1-318', 'Phòng C1-318 (Bảo vệ luận án SĐH)', 'Room C1-318 (Thesis Defense)', 'C1-318室（学位論文審査室）', 3, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S4'),

        -- C2 (5 rooms: F2 5)
        ('C2', 'C2-207', 'Phòng C2-207 (Đoàn thể)', 'Room C2-207 (Union Office)', 'C2-207室（学生団体）', 2, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S5'),
        ('C2', 'C2-208', 'Phòng C2-208 (Đoàn thể)', 'Room C2-208 (Union Office)', 'C2-208室（学生団体）', 2, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S5'),
        ('C2', 'C2-214', 'Phòng C2-214 (Đoàn thể)', 'Room C2-214 (Union Office)', 'C2-214室（学生団体）', 2, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S5'),
        ('C2', 'C2-215', 'Phòng C2-215 (Đoàn thể)', 'Room C2-215 (Union Office)', 'C2-215室（学生団体）', 2, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S5'),
        ('C2', 'C2-216', 'Phòng C2-216 (Đoàn thể)', 'Room C2-216 (Union Office)', 'C2-216室（学生団体）', 2, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S5'),

        -- C7 (6 rooms: F2 1, F3 3, F6 2; C7-E301 intentionally excluded)
        ('C7', 'C7-223', 'Phòng C7-223 (Hội thảo & Đào tạo)', 'Room C7-223 (Seminar & Training)', 'C7-223講義・セミナー室', 2, 'CLASSROOM_COMPACT', NULL, 3.0, 4.0, 'MODERATE', TRUE, 'S8'),
        ('C7', 'C7-M310', 'Phòng C7-M310 (Văn phòng Khoa)', 'Room C7-M310 (Faculty Office)', 'C7-M310事務室', 3, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S6'),
        ('C7', 'C7-M312', 'Phòng C7-M312 (Khoa Ngoại ngữ SOFL)', 'Room C7-M312 (SOFL Office)', 'C7-M312外国語学部(SOFL)事務室', 3, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S9'),
        ('C7', 'C7-M321', 'Phòng C7-M321 (Văn phòng đơn vị)', 'Room C7-M321 (Unit Office)', 'C7-M321事務室', 3, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S6'),
        ('C7', 'C7-E605', 'Phòng C7-E605 (Văn phòng Trường SEEE)', 'Room C7-E605 (SEEE School Office)', 'C7-E605電気電子学部(SEEE)事務室', 6, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S6,S9'),
        ('C7', 'C7-614M', 'Phòng C7-614M (Văn phòng Trường Cơ khí SME)', 'Room C7-614M (SME School Office)', 'C7-614M機械学部(SME)事務室', 6, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S6,S9'),

        -- D3 (14 rooms: F1 2, F2 1, F3 2, F4 5, F5 4)
        ('D3', 'D3-101', 'Giảng đường D3-101', 'Hall D3-101', 'D3-101講義室', 1, 'LECTURE_TIERED', 234, 4.0, 7.0, 'MODERATE', TRUE, 'S1'),
        ('D3', 'D3-106', 'Phòng D3-106 (Văn phòng đơn vị đào tạo)', 'Room D3-106 (Academic Office)', 'D3-106事務室', 1, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S6'),
        ('D3', 'D3-201', 'Giảng đường D3-201', 'Hall D3-201', 'D3-201講義室', 2, 'LECTURE_TIERED', 234, 4.0, 7.0, 'MODERATE', TRUE, 'S1'),
        ('D3', 'D3-301', 'Giảng đường D3-301', 'Hall D3-301', 'D3-301講義室', 3, 'LECTURE_TIERED', 234, 4.0, 7.0, 'MODERATE', TRUE, 'S1'),
        ('D3', 'D3-306', 'Phòng D3-306 (Văn phòng đơn vị đào tạo)', 'Room D3-306 (Academic Office)', 'D3-306事務室', 3, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S6'),
        ('D3', 'D3-401', 'Giảng đường D3-401', 'Hall D3-401', 'D3-401講義室', 4, 'LECTURE_TIERED', 234, 4.0, 7.0, 'MODERATE', TRUE, 'S1'),
        ('D3', 'D3-402', 'Phòng D3-402', 'Room D3-402', 'D3-402教室', 4, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D3', 'D3-403', 'Phòng D3-403', 'Room D3-403', 'D3-403教室', 4, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D3', 'D3-404', 'Phòng D3-404', 'Room D3-404', 'D3-404教室', 4, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D3', 'D3-405', 'Phòng D3-405', 'Room D3-405', 'D3-405教室', 4, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D3', 'D3-501', 'Giảng đường D3-501', 'Hall D3-501', 'D3-501講義室', 5, 'LECTURE_TIERED', 234, 4.0, 7.0, 'MODERATE', TRUE, 'S1'),
        ('D3', 'D3-505', 'Phòng D3-505', 'Room D3-505', 'D3-505教室', 5, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D3', 'D3-506', 'Phòng D3-506', 'Room D3-506', 'D3-506教室', 5, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D3', 'D3-507', 'Giảng đường D3-507', 'Hall D3-507', 'D3-507講義室', 5, 'LECTURE_TIERED', 120, 4.0, 5.0, 'MODERATE', TRUE, 'S1'),

        -- D3-5 (8 rooms: F1 1, F2 2, F3 1, F4 1, F5 3; canonical D3-5-xxx codes)
        ('D3-5', 'D3-5-101', 'Phòng D3,5-101', 'Room D3-5-101 (D3,5-101)', 'D3,5-101教室', 1, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D3-5', 'D3-5-201', 'Giảng đường D3,5-201', 'Hall D3-5-201 (D3,5-201)', 'D3,5-201講義室', 2, 'LECTURE_TIERED', 192, 4.0, 6.0, 'MODERATE', TRUE, 'S1,S2'),
        ('D3-5', 'D3-5-203', 'Phòng D3,5-203', 'Room D3-5-203 (D3,5-203)', 'D3,5-203教室', 2, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D3-5', 'D3-5-301', 'Giảng đường D3,5-301', 'Hall D3-5-301 (D3,5-301)', 'D3,5-301講義室', 3, 'LECTURE_TIERED', 192, 4.0, 6.0, 'MODERATE', TRUE, 'S1'),
        ('D3-5', 'D3-5-401', 'Giảng đường D3,5-401', 'Hall D3-5-401 (D3,5-401)', 'D3,5-401講義室', 4, 'LECTURE_TIERED', 192, 4.0, 6.0, 'MODERATE', TRUE, 'S1'),
        ('D3-5', 'D3-5-501', 'Giảng đường D3,5-501', 'Hall D3-5-501 (D3,5-501)', 'D3,5-501講義室', 5, 'LECTURE_TIERED', 192, 4.0, 6.0, 'MODERATE', TRUE, 'S1'),
        ('D3-5', 'D3-5-502a', 'Phòng D3,5-502a', 'Room D3-5-502a (D3,5-502a)', 'D3,5-502a教室', 5, 'CLASSROOM_COMPACT', 54, 3.0, 4.0, 'MODERATE', TRUE, 'S1'),
        ('D3-5', 'D3-5-503', 'Phòng D3,5-503', 'Room D3-5-503 (D3,5-503)', 'D3,5-503教室', 5, 'CLASSROOM_COMPACT', 60, 3.0, 4.0, 'MODERATE', TRUE, 'S1'),

        -- D5 (18 rooms: F1 5, F2 5, F4 4, F5 4)
        ('D5', 'D5-101', 'Phòng D5-101', 'Room D5-101', 'D5-101教室', 1, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D5', 'D5-102', 'Phòng D5-102', 'Room D5-102', 'D5-102教室', 1, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D5', 'D5-103', 'Giảng đường D5-103', 'Hall D5-103', 'D5-103講義室', 1, 'LECTURE_TIERED', 144, 4.0, 6.0, 'MODERATE', TRUE, 'S1'),
        ('D5', 'D5-104', 'Giảng đường D5-104', 'Hall D5-104', 'D5-104講義室', 1, 'LECTURE_TIERED', 144, 4.0, 6.0, 'MODERATE', TRUE, 'S1'),
        ('D5', 'D5-105', 'Giảng đường D5-105', 'Hall D5-105', 'D5-105講義室', 1, 'LECTURE_TIERED', 120, 4.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D5', 'D5-201', 'Phòng D5-201', 'Room D5-201', 'D5-201教室', 2, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D5', 'D5-202', 'Phòng D5-202', 'Room D5-202', 'D5-202教室', 2, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D5', 'D5-203', 'Giảng đường D5-203', 'Hall D5-203', 'D5-203講義室', 2, 'LECTURE_TIERED', 144, 4.0, 6.0, 'MODERATE', TRUE, 'S1'),
        ('D5', 'D5-204', 'Giảng đường D5-204', 'Hall D5-204', 'D5-204講義室', 2, 'LECTURE_TIERED', 144, 4.0, 6.0, 'MODERATE', TRUE, 'S1'),
        ('D5', 'D5-205', 'Giảng đường D5-205', 'Hall D5-205', 'D5-205講義室', 2, 'LECTURE_TIERED', 120, 4.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D5', 'D5-403', 'Phòng D5-403', 'Room D5-403', 'D5-403教室', 4, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D5', 'D5-404', 'Phòng D5-404', 'Room D5-404', 'D5-404教室', 4, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D5', 'D5-405', 'Phòng D5-405', 'Room D5-405', 'D5-405教室', 4, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D5', 'D5-406', 'Giảng đường D5-406', 'Hall D5-406', 'D5-406講義室', 4, 'LECTURE_TIERED', 120, 4.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D5', 'D5-503', 'Phòng D5-503', 'Room D5-503', 'D5-503教室', 5, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D5', 'D5-504', 'Phòng D5-504', 'Room D5-504', 'D5-504教室', 5, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D5', 'D5-505', 'Phòng D5-505', 'Room D5-505', 'D5-505教室', 5, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D5', 'D5-506', 'Giảng đường D5-506', 'Hall D5-506', 'D5-506講義室', 5, 'LECTURE_TIERED', 120, 4.0, 5.0, 'MODERATE', TRUE, 'S1'),

        -- D6 (20 rooms across 4 floors: F1 7, F2 3, F3 7, F4 3)
        ('D6', 'D6-101', 'Phòng D6-101', 'Room D6-101', 'D6-101教室', 1, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D6', 'D6-102', 'Phòng D6-102', 'Room D6-102', 'D6-102教室', 1, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D6', 'D6-103', 'Phòng D6-103', 'Room D6-103', 'D6-103教室', 1, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D6', 'D6-104', 'Phòng D6-104', 'Room D6-104', 'D6-104教室', 1, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D6', 'D6-105', 'Phòng D6-105', 'Room D6-105', 'D6-105教室', 1, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D6', 'D6-106', 'Phòng D6-106', 'Room D6-106', 'D6-106教室', 1, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D6', 'D6-107', 'Giảng đường D6-107', 'Hall D6-107', 'D6-107講義室', 1, 'LECTURE_TIERED', 112, 4.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D6', 'D6-205', 'Phòng D6-205', 'Room D6-205', 'D6-205教室', 2, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D6', 'D6-206', 'Phòng D6-206', 'Room D6-206', 'D6-206教室', 2, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1,S2'),
        ('D6', 'D6-208', 'Giảng đường D6-208', 'Hall D6-208', 'D6-208講義室', 2, 'LECTURE_TIERED', 198, 4.0, 6.0, 'MODERATE', TRUE, 'S1'),
        ('D6', 'D6-301', 'Phòng D6-301', 'Room D6-301', 'D6-301教室', 3, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D6', 'D6-302', 'Phòng D6-302', 'Room D6-302', 'D6-302教室', 3, 'CLASSROOM_COMPACT', 56, 3.0, 4.0, 'QUIET', TRUE, 'S1'),
        ('D6', 'D6-303', 'Phòng D6-303', 'Room D6-303', 'D6-303教室', 3, 'CLASSROOM_COMPACT', 56, 3.0, 4.0, 'QUIET', TRUE, 'S1'),
        ('D6', 'D6-304', 'Phòng D6-304', 'Room D6-304', 'D6-304教室', 3, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D6', 'D6-305', 'Phòng D6-305', 'Room D6-305', 'D6-305教室', 3, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D6', 'D6-306', 'Giảng đường D6-306', 'Hall D6-306', 'D6-306講義室', 3, 'LECTURE_TIERED', 198, 4.0, 6.0, 'MODERATE', TRUE, 'S1'),
        ('D6', 'D6-309', 'Phòng D6-309 (Phòng thi ĐTVT)', 'Room D6-309 (Exam Room)', 'D6-309教室', 3, 'CLASSROOM_COMPACT', NULL, 2.0, 5.0, 'QUIET', TRUE, 'S2'),
        ('D6', 'D6-403', 'Phòng D6-403', 'Room D6-403', 'D6-403教室', 4, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D6', 'D6-404', 'Phòng D6-404', 'Room D6-404', 'D6-404教室', 4, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D6', 'D6-405', 'Phòng D6-405', 'Room D6-405', 'D6-405教室', 4, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),

        -- D7 (26 rooms: F1 4, F2 3, F3 7, F4 3, F5 9)
        ('D7', 'D7-102', 'Giảng đường D7-102', 'Hall D7-102', 'D7-102講義室', 1, 'LECTURE_TIERED', 172, 4.0, 6.0, 'MODERATE', TRUE, 'S1'),
        ('D7', 'D7-103', 'Phòng D7-103', 'Room D7-103', 'D7-103教室', 1, 'CLASSROOM_COMPACT', 96, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D7', 'D7-106', 'Phòng D7-106', 'Room D7-106', 'D7-106教室', 1, 'CLASSROOM_COMPACT', 30, 2.0, 4.0, 'QUIET', TRUE, 'S1'),
        ('D7', 'D7-107', 'Phòng D7-107', 'Room D7-107', 'D7-107教室', 1, 'CLASSROOM_COMPACT', 45, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D7', 'D7-201', 'Phòng D7-201 (Hội thảo & Đào tạo)', 'Room D7-201 (Seminar & Training)', 'D7-201セミナー・研修室', 2, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S8'),
        ('D7', 'D7-204', 'Phòng D7-204', 'Room D7-204', 'D7-204教室', 2, 'CLASSROOM_COMPACT', 48, 3.0, 4.0, 'QUIET', TRUE, 'S1'),
        ('D7', 'D7-206', 'Phòng D7-206', 'Room D7-206', 'D7-206教室', 2, 'CLASSROOM_COMPACT', 60, 3.0, 4.0, 'MODERATE', TRUE, 'S1'),
        ('D7', 'D7-301', 'Phòng D7-301', 'Room D7-301', 'D7-301教室', 3, 'CLASSROOM_COMPACT', 72, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D7', 'D7-302', 'Phòng D7-302', 'Room D7-302', 'D7-302教室', 3, 'CLASSROOM_COMPACT', 72, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D7', 'D7-303', 'Phòng D7-303', 'Room D7-303', 'D7-303教室', 3, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D7', 'D7-304', 'Phòng D7-304', 'Room D7-304', 'D7-304教室', 3, 'CLASSROOM_COMPACT', 88, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D7', 'D7-305', 'Phòng D7-305', 'Room D7-305', 'D7-305教室', 3, 'CLASSROOM_COMPACT', 42, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D7', 'D7-306', 'Phòng D7-306', 'Room D7-306', 'D7-306教室', 3, 'CLASSROOM_COMPACT', 60, 3.0, 4.0, 'MODERATE', TRUE, 'S1'),
        ('D7', 'D7-307', 'Phòng D7-307', 'Room D7-307', 'D7-307教室', 3, 'CLASSROOM_COMPACT', 45, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D7', 'D7-401A', 'Phòng D7-401A', 'Room D7-401A', 'D7-401A教室', 4, 'CLASSROOM_COMPACT', 48, 3.0, 4.0, 'QUIET', TRUE, 'S1'),
        ('D7', 'D7-404', 'Phòng D7-404', 'Room D7-404', 'D7-404教室', 4, 'CLASSROOM_COMPACT', 50, 3.0, 4.0, 'QUIET', TRUE, 'S1'),
        ('D7', 'D7-405', 'Phòng D7-405', 'Room D7-405', 'D7-405教室', 4, 'CLASSROOM_COMPACT', 50, 3.0, 4.0, 'QUIET', TRUE, 'S1'),
        ('D7', 'D7-500', 'Phòng D7-500', 'Room D7-500', 'D7-500教室', 5, 'CLASSROOM_COMPACT', 33, 2.0, 4.0, 'QUIET', TRUE, 'S1'),
        ('D7', 'D7-501A', 'Phòng D7-501A', 'Room D7-501A', 'D7-501A教室', 5, 'CLASSROOM_COMPACT', 42, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D7', 'D7-501B', 'Phòng D7-501B', 'Room D7-501B', 'D7-501B教室', 5, 'CLASSROOM_COMPACT', 72, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D7', 'D7-502A', 'Phòng D7-502A', 'Room D7-502A', 'D7-502A教室', 5, 'CLASSROOM_COMPACT', 48, 3.0, 4.0, 'QUIET', TRUE, 'S1'),
        ('D7', 'D7-502B', 'Phòng D7-502B', 'Room D7-502B', 'D7-502B教室', 5, 'CLASSROOM_COMPACT', 72, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D7', 'D7-503A', 'Phòng D7-503A', 'Room D7-503A', 'D7-503A教室', 5, 'CLASSROOM_COMPACT', 48, 3.0, 4.0, 'QUIET', TRUE, 'S1'),
        ('D7', 'D7-503B', 'Phòng D7-503B', 'Room D7-503B', 'D7-503B教室', 5, 'CLASSROOM_COMPACT', 72, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D7', 'D7-504', 'Phòng D7-504', 'Room D7-504', 'D7-504教室', 5, 'CLASSROOM_COMPACT', 60, 3.0, 4.0, 'MODERATE', TRUE, 'S1'),
        ('D7', 'D7-505', 'Phòng D7-505', 'Room D7-505', 'D7-505教室', 5, 'CLASSROOM_COMPACT', 60, 3.0, 4.0, 'MODERATE', TRUE, 'S1'),

        -- D8 (32 rooms: F2 7, F3 9, F4 8, F5 7, F7 1)
        ('D8', 'D8-201', 'Phòng vẽ D8-201', 'Drafting Room D8-201', 'D8-201製図室', 2, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D8', 'D8-202', 'Phòng D8-202', 'Room D8-202', 'D8-202教室', 2, 'CLASSROOM_COMPACT', 80, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D8', 'D8-203', 'Phòng vẽ D8-203', 'Drafting Room D8-203', 'D8-203製図室', 2, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D8', 'D8-205', 'Phòng vẽ D8-205', 'Drafting Room D8-205', 'D8-205製図室', 2, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D8', 'D8-206', 'Phòng D8-206', 'Room D8-206', 'D8-206教室', 2, 'CLASSROOM_COMPACT', 88, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D8', 'D8-207', 'Phòng vẽ D8-207', 'Drafting Room D8-207', 'D8-207製図室', 2, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D8', 'D8-208', 'Phòng D8-208', 'Room D8-208', 'D8-208教室', 2, 'CLASSROOM_COMPACT', 88, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D8', 'D8-301', 'Phòng D8-301', 'Room D8-301', 'D8-301教室', 3, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D8', 'D8-302', 'Phòng D8-302', 'Room D8-302', 'D8-302教室', 3, 'CLASSROOM_COMPACT', 88, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D8', 'D8-303', 'Phòng D8-303', 'Room D8-303', 'D8-303教室', 3, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D8', 'D8-304', 'Phòng D8-304', 'Room D8-304', 'D8-304教室', 3, 'CLASSROOM_COMPACT', 88, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D8', 'D8-305', 'Phòng D8-305', 'Room D8-305', 'D8-305教室', 3, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D8', 'D8-306', 'Phòng D8-306', 'Room D8-306', 'D8-306教室', 3, 'CLASSROOM_COMPACT', 88, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D8', 'D8-307', 'Phòng D8-307', 'Room D8-307', 'D8-307教室', 3, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D8', 'D8-309', 'Phòng D8-309', 'Room D8-309', 'D8-309教室', 3, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D8', 'D8-311', 'Phòng D8-311', 'Room D8-311', 'D8-311教室', 3, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D8', 'D8-401', 'Phòng D8-401', 'Room D8-401', 'D8-401教室', 4, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D8', 'D8-402', 'Phòng D8-402', 'Room D8-402', 'D8-402教室', 4, 'CLASSROOM_COMPACT', 60, 3.0, 4.0, 'MODERATE', TRUE, 'S1'),
        ('D8', 'D8-403', 'Phòng D8-403', 'Room D8-403', 'D8-403教室', 4, 'CLASSROOM_COMPACT', 88, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D8', 'D8-404', 'Phòng D8-404 (Phòng nghỉ)', 'Room D8-404 (Faculty Lounge)', 'D8-404休憩室', 4, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S1'),
        ('D8', 'D8-405', 'Phòng D8-405', 'Room D8-405', 'D8-405教室', 4, 'CLASSROOM_COMPACT', 88, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D8', 'D8-406', 'Phòng D8-406', 'Room D8-406', 'D8-406教室', 4, 'CLASSROOM_COMPACT', 88, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D8', 'D8-407', 'Phòng D8-407', 'Room D8-407', 'D8-407教室', 4, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D8', 'D8-408', 'Phòng D8-408', 'Room D8-408', 'D8-408教室', 4, 'CLASSROOM_COMPACT', 88, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D8', 'D8-501', 'Phòng D8-501', 'Room D8-501', 'D8-501教室', 5, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D8', 'D8-502', 'Phòng D8-502', 'Room D8-502', 'D8-502教室', 5, 'CLASSROOM_COMPACT', 80, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D8', 'D8-503', 'Phòng D8-503', 'Room D8-503', 'D8-503教室', 5, 'CLASSROOM_COMPACT', 80, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D8', 'D8-504', 'Phòng D8-504', 'Room D8-504', 'D8-504教室', 5, 'CLASSROOM_COMPACT', 80, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D8', 'D8-505', 'Phòng D8-505', 'Room D8-505', 'D8-505教室', 5, 'CLASSROOM_COMPACT', 80, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D8', 'D8-506', 'Phòng D8-506', 'Room D8-506', 'D8-506教室', 5, 'CLASSROOM_COMPACT', 88, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('D8', 'D8-507', 'Phòng D8-507', 'Room D8-507', 'D8-507教室', 5, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('D8', 'D8-706', 'Phòng D8-706 (Văn phòng Trường Vật liệu SMSE)', 'Room D8-706 (SMSE School Office)', 'D8-706材料科学技術学部(SMSE)事務室', 7, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S6'),

        -- B1 (22 rooms: F2 5, F3 8, F4 2, F5 2, F6 1, F7 1, F8 2, F9 1)
        ('B1', 'B1-201', 'Phòng B1-201', 'Room B1-201', 'B1-201教室', 2, 'CLASSROOM_COMPACT', 66, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('B1', 'B1-202', 'Phòng B1-202', 'Room B1-202', 'B1-202教室', 2, 'CLASSROOM_COMPACT', 70, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('B1', 'B1-203', 'Phòng B1-203', 'Room B1-203', 'B1-203教室', 2, 'CLASSROOM_COMPACT', 71, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('B1', 'B1-204', 'Phòng B1-204', 'Room B1-204', 'B1-204教室', 2, 'CLASSROOM_COMPACT', 72, 3.0, 5.0, 'MODERATE', TRUE, 'S1'),
        ('B1', 'B1-205', 'Giảng đường B1-205', 'Hall B1-205', 'B1-205講義室', 2, 'LECTURE_TIERED', 144, 4.0, 6.0, 'MODERATE', TRUE, 'S1'),
        ('B1', 'B1-301a', 'Phòng B1-301a', 'Room B1-301a', 'B1-301a教室', 3, 'CLASSROOM_COMPACT', 48, 3.0, 4.0, 'QUIET', TRUE, 'S1'),
        ('B1', 'B1-301b', 'Phòng B1-301b', 'Room B1-301b', 'B1-301b教室', 3, 'CLASSROOM_COMPACT', 36, 2.0, 4.0, 'QUIET', TRUE, 'S1'),
        ('B1', 'B1-302a', 'Phòng B1-302a', 'Room B1-302a', 'B1-302a教室', 3, 'CLASSROOM_COMPACT', 48, 3.0, 4.0, 'QUIET', TRUE, 'S1'),
        ('B1', 'B1-302b', 'Phòng B1-302b', 'Room B1-302b', 'B1-302b教室', 3, 'CLASSROOM_COMPACT', 34, 2.0, 4.0, 'QUIET', TRUE, 'S1'),
        ('B1', 'B1-303a', 'Phòng B1-303a', 'Room B1-303a', 'B1-303a教室', 3, 'CLASSROOM_COMPACT', 48, 3.0, 4.0, 'QUIET', TRUE, 'S1'),
        ('B1', 'B1-303b', 'Phòng B1-303b', 'Room B1-303b', 'B1-303b教室', 3, 'CLASSROOM_COMPACT', 36, 2.0, 4.0, 'QUIET', TRUE, 'S1'),
        ('B1', 'B1-304', 'Phòng B1-304', 'Room B1-304', 'B1-304教室', 3, 'CLASSROOM_COMPACT', 44, 2.0, 5.0, 'QUIET', TRUE, 'S1'),
        ('B1', 'B1-HOI-TRUONG', 'Hội trường B1', 'B1 Auditorium', 'B1講堂', 3, 'AUDITORIUM', 350, 6.0, 8.0, 'MODERATE', FALSE, 'S1'),
        ('B1', 'B1-407B', 'Phòng B1-407B (Trung tâm ĐMST & Thực tập)', 'Room B1-407B (Innovation & Internship)', 'B1-407Bイノベーション室', 4, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S8'),
        ('B1', 'B1-409', 'Phòng B1-409 (Phòng trực Cố vấn học tập)', 'Room B1-409 (Academic Advising)', 'B1-409学習相談室', 4, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S8'),
        ('B1', 'B1-504', 'Phòng B1-504 (HUST-NAVER AI Space)', 'Room B1-504 (HUST-NAVER AI Space)', 'B1-504 HUST-NAVER AI Space', 5, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S8'),
        ('B1', 'B1-505', 'Phòng B1-505 (Văn phòng Trường CNTT&TT SoICT)', 'Room B1-505 (SoICT School Office)', 'B1-505情報通信技術学部(SoICT)事務室', 5, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S6,S8'),
        ('B1', 'B1-601', 'Phòng B1-601 (Bộ môn & PTN)', 'Room B1-601 (Department & Lab)', 'B1-601研究室・実験室', 6, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S8'),
        ('B1', 'B1-704', 'Phòng B1-704 (Bộ môn & PTN)', 'Room B1-704 (Department & Lab)', 'B1-704研究室・実験室', 7, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S8'),
        ('B1', 'B1-801', 'Phòng B1-801 (Bộ môn & PTN)', 'Room B1-801 (Department & Lab)', 'B1-801研究室・実験室', 8, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S8'),
        ('B1', 'B1-803', 'Phòng B1-803 (Bộ môn & PTN)', 'Room B1-803 (Department & Lab)', 'B1-803研究室・実験室', 8, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S8'),
        ('B1', 'B1-901', 'Phòng B1-901 (Bộ môn & PTN)', 'Room B1-901 (Department & Lab)', 'B1-901研究室・実験室', 9, 'OFFICE_LAB', NULL, 2.0, 3.0, 'QUIET', TRUE, 'S8')
) AS r(
    building_code, code, name_vi, name_en, name_ja, floor_number,
    room_profile, capacity_seats, layout_width, layout_height, noise_level, has_near_window,
    source_ref
)
JOIN buildings b ON b.code = r.building_code
ON CONFLICT (code) DO NOTHING;
