-- PowerLink V22 Complete Verified HUST Room Catalog Seed (DML ONLY, zero DDL)
-- Expands D9 (+32 -> 37), D4 (+25 -> 28), TC (+40 -> 43), and TQB (+13 -> 19) to 127 total rooms.
-- Only the 17 original V2 field-verified rooms keep is_estimated = FALSE;
-- all 110 rooms introduced here are explicitly marked is_estimated = TRUE.

INSERT INTO rooms (
    building_id, code, name_vi, name_en, name_ja, floor_number,
    room_profile, capacity_seats, layout_width, layout_height, noise_level, has_near_window,
    is_estimated
)
SELECT b.id, r.code, r.name_vi, r.name_en, r.name_ja, r.floor_number,
       r.room_profile, r.capacity_seats, r.layout_width, r.layout_height, r.noise_level, r.has_near_window,
       TRUE
FROM (
    VALUES
        -- D9 (+32 rooms: F1 7, F2 6, F3 5, F4 7, F5 7)
        ('D9', 'D9-101', 'Giảng đường D9-101', 'Hall D9-101', 'D9-101階段講義室', 1, 'LECTURE_TIERED', 224, 4.0, 7.0, 'MODERATE', TRUE),
        ('D9', 'D9-102', 'Phòng D9-102', 'Room D9-102', 'D9-102講義室', 1, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('D9', 'D9-103', 'Phòng D9-103', 'Room D9-103', 'D9-103講義室', 1, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('D9', 'D9-104', 'Phòng D9-104', 'Room D9-104', 'D9-104講義室', 1, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('D9', 'D9-105', 'Giảng đường D9-105', 'Hall D9-105', 'D9-105大講義室', 1, 'LECTURE_TIERED', 144, 4.0, 6.0, 'MODERATE', TRUE),
        ('D9', 'D9-106', 'Giảng đường D9-106', 'Hall D9-106', 'D9-106大講義室', 1, 'LECTURE_TIERED', 144, 4.0, 6.0, 'MODERATE', TRUE),
        ('D9', 'D9-107', 'Phòng D9-107', 'Room D9-107', 'D9-107講義室', 1, 'CLASSROOM_COMPACT', 32, 2.0, 4.0, 'MODERATE', TRUE),
        ('D9', 'D9-202', 'Phòng D9-202', 'Room D9-202', 'D9-202講義室', 2, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('D9', 'D9-203', 'Phòng D9-203', 'Room D9-203', 'D9-203講義室', 2, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('D9', 'D9-204', 'Phòng D9-204', 'Room D9-204', 'D9-204講義室', 2, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('D9', 'D9-205', 'Giảng đường D9-205', 'Hall D9-205', 'D9-205大講義室', 2, 'LECTURE_TIERED', 144, 4.0, 6.0, 'MODERATE', TRUE),
        ('D9', 'D9-206', 'Giảng đường D9-206', 'Hall D9-206', 'D9-206大講義室', 2, 'LECTURE_TIERED', 144, 4.0, 6.0, 'MODERATE', TRUE),
        ('D9', 'D9-207', 'Phòng D9-207', 'Room D9-207', 'D9-207講義室', 2, 'CLASSROOM_COMPACT', 32, 2.0, 4.0, 'MODERATE', TRUE),
        ('D9', 'D9-301', 'Giảng đường D9-301', 'Hall D9-301', 'D9-301階段講義室', 3, 'LECTURE_TIERED', 224, 4.0, 7.0, 'MODERATE', TRUE),
        ('D9', 'D9-303', 'Phòng D9-303', 'Room D9-303', 'D9-303講義室', 3, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('D9', 'D9-304', 'Phòng D9-304', 'Room D9-304', 'D9-304講義室', 3, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('D9', 'D9-305', 'Giảng đường D9-305', 'Hall D9-305', 'D9-305大講義室', 3, 'LECTURE_TIERED', 144, 4.0, 6.0, 'MODERATE', TRUE),
        ('D9', 'D9-307', 'Phòng D9-307', 'Room D9-307', 'D9-307講義室', 3, 'CLASSROOM_COMPACT', 32, 2.0, 4.0, 'MODERATE', TRUE),
        ('D9', 'D9-402', 'Phòng D9-402', 'Room D9-402', 'D9-402講義室', 4, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('D9', 'D9-403', 'Phòng D9-403', 'Room D9-403', 'D9-403講義室', 4, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('D9', 'D9-404', 'Phòng D9-404', 'Room D9-404', 'D9-404講義室', 4, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('D9', 'D9-405', 'Phòng D9-405', 'Room D9-405', 'D9-405講義室', 4, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('D9', 'D9-406', 'Phòng D9-406', 'Room D9-406', 'D9-406講義室', 4, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('D9', 'D9-407', 'Phòng D9-407', 'Room D9-407', 'D9-407講義室', 4, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('D9', 'D9-408', 'Phòng D9-408', 'Room D9-408', 'D9-408講義室', 4, 'CLASSROOM_COMPACT', 32, 2.0, 4.0, 'MODERATE', TRUE),
        ('D9', 'D9-502', 'Phòng D9-502', 'Room D9-502', 'D9-502講義室', 5, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('D9', 'D9-503', 'Phòng D9-503', 'Room D9-503', 'D9-503講義室', 5, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('D9', 'D9-504', 'Phòng D9-504', 'Room D9-504', 'D9-504講義室', 5, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('D9', 'D9-505', 'Phòng D9-505', 'Room D9-505', 'D9-505講義室', 5, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('D9', 'D9-506', 'Phòng D9-506', 'Room D9-506', 'D9-506講義室', 5, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('D9', 'D9-507', 'Phòng D9-507', 'Room D9-507', 'D9-507講義室', 5, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('D9', 'D9-508', 'Phòng D9-508', 'Room D9-508', 'D9-508講義室', 5, 'CLASSROOM_COMPACT', 32, 2.0, 4.0, 'MODERATE', TRUE),

        -- D4 (+25 rooms: F1 4, F3 8, F4 8, F5 5; F2 office floor excluded)
        ('D4', 'D4-102', 'Phòng D4-102', 'Room D4-102', 'D4-102教室', 1, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-103', 'Phòng D4-103', 'Room D4-103', 'D4-103教室', 1, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-104', 'Phòng D4-104', 'Room D4-104', 'D4-104教室', 1, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-105', 'Phòng D4-105', 'Room D4-105', 'D4-105教室', 1, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-301', 'Phòng D4-301', 'Room D4-301', 'D4-301教室', 3, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-303', 'Phòng D4-303', 'Room D4-303', 'D4-303教室', 3, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-304', 'Phòng D4-304', 'Room D4-304', 'D4-304教室', 3, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-305', 'Phòng D4-305', 'Room D4-305', 'D4-305教室', 3, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-306', 'Phòng D4-306', 'Room D4-306', 'D4-306教室', 3, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-307', 'Phòng D4-307', 'Room D4-307', 'D4-307教室', 3, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-308', 'Phòng D4-308', 'Room D4-308', 'D4-308教室', 3, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-309', 'Phòng D4-309', 'Room D4-309', 'D4-309教室', 3, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-401', 'Phòng D4-401', 'Room D4-401', 'D4-401教室', 4, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-403', 'Phòng D4-403', 'Room D4-403', 'D4-403教室', 4, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-404', 'Phòng D4-404', 'Room D4-404', 'D4-404教室', 4, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-405', 'Phòng D4-405', 'Room D4-405', 'D4-405教室', 4, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-406', 'Phòng D4-406', 'Room D4-406', 'D4-406教室', 4, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-407', 'Phòng D4-407', 'Room D4-407', 'D4-407教室', 4, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-408', 'Phòng D4-408', 'Room D4-408', 'D4-408教室', 4, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-409', 'Phòng D4-409', 'Room D4-409', 'D4-409教室', 4, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-501', 'Phòng D4-501', 'Room D4-501', 'D4-501教室', 5, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-502', 'Phòng D4-502', 'Room D4-502', 'D4-502教室', 5, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-503', 'Phòng D4-503', 'Room D4-503', 'D4-503教室', 5, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-504', 'Phòng D4-504', 'Room D4-504', 'D4-504教室', 5, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),
        ('D4', 'D4-505', 'Phòng D4-505', 'Room D4-505', 'D4-505教室', 5, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'QUIET', TRUE),

        -- TC (+40 rooms: F2 9, F3 9, F4 9, F5 13; F1 administrative & textile labs excluded)
        ('TC', 'TC-205', 'Giảng đường TC-205', 'Hall TC-205', 'TC-205講義室', 2, 'LECTURE_TIERED', 156, 3.0, 6.0, 'MODERATE', TRUE),
        ('TC', 'TC-207', 'Giảng đường TC-207', 'Hall TC-207', 'TC-207講義室', 2, 'LECTURE_TIERED', 120, 4.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-208', 'Phòng TC-208', 'Room TC-208', 'TC-208教室', 2, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-208A', 'Phòng TC-208A', 'Room TC-208A', 'TC-208A教室', 2, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-209', 'Phòng TC-209', 'Room TC-209', 'TC-209教室', 2, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-210', 'Phòng TC-210', 'Room TC-210', 'TC-210教室', 2, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-211', 'Phòng TC-211', 'Room TC-211', 'TC-211教室', 2, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-212', 'Phòng TC-212', 'Room TC-212', 'TC-212教室', 2, 'CLASSROOM_COMPACT', 96, 3.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-213', 'Phòng TC-213', 'Room TC-213', 'TC-213教室', 2, 'CLASSROOM_COMPACT', 96, 3.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-304', 'Giảng đường TC-304', 'Hall TC-304', 'TC-304講義室', 3, 'LECTURE_TIERED', 156, 3.0, 6.0, 'MODERATE', TRUE),
        ('TC', 'TC-305', 'Giảng đường TC-305', 'Hall TC-305', 'TC-305講義室', 3, 'LECTURE_TIERED', 156, 3.0, 6.0, 'MODERATE', TRUE),
        ('TC', 'TC-306', 'Phòng TC-306', 'Room TC-306', 'TC-306教室', 3, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-307', 'Giảng đường TC-307', 'Hall TC-307', 'TC-307講義室', 3, 'LECTURE_TIERED', 120, 4.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-308', 'Phòng TC-308', 'Room TC-308', 'TC-308教室', 3, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-309', 'Phòng TC-309', 'Room TC-309', 'TC-309教室', 3, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-310', 'Phòng TC-310', 'Room TC-310', 'TC-310教室', 3, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-311', 'Phòng TC-311', 'Room TC-311', 'TC-311教室', 3, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-312', 'Giảng đường TC-312', 'Hall TC-312', 'TC-312大講義室', 3, 'LECTURE_TIERED', 214, 4.0, 7.0, 'MODERATE', TRUE),
        ('TC', 'TC-404', 'Giảng đường TC-404', 'Hall TC-404', 'TC-404講義室', 4, 'LECTURE_TIERED', 156, 3.0, 6.0, 'MODERATE', TRUE),
        ('TC', 'TC-405', 'Giảng đường TC-405', 'Hall TC-405', 'TC-405講義室', 4, 'LECTURE_TIERED', 156, 3.0, 6.0, 'MODERATE', TRUE),
        ('TC', 'TC-406', 'Phòng TC-406', 'Room TC-406', 'TC-406教室', 4, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-407', 'Giảng đường TC-407', 'Hall TC-407', 'TC-407講義室', 4, 'LECTURE_TIERED', 120, 4.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-408', 'Phòng TC-408', 'Room TC-408', 'TC-408教室', 4, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-409', 'Giảng đường TC-409', 'Hall TC-409', 'TC-409講義室', 4, 'LECTURE_TIERED', 128, 4.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-410', 'Giảng đường TC-410', 'Hall TC-410', 'TC-410講義室', 4, 'LECTURE_TIERED', 128, 4.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-411', 'Giảng đường TC-411', 'Hall TC-411', 'TC-411講義室', 4, 'LECTURE_TIERED', 128, 4.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-412', 'Giảng đường TC-412', 'Hall TC-412', 'TC-412大講義室', 4, 'LECTURE_TIERED', 214, 4.0, 7.0, 'MODERATE', TRUE),
        ('TC', 'TC-501', 'Phòng TC-501', 'Room TC-501', 'TC-501教室', 5, 'CLASSROOM_COMPACT', 80, 3.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-502', 'Phòng TC-502', 'Room TC-502', 'TC-502教室', 5, 'CLASSROOM_COMPACT', 80, 3.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-504', 'Giảng đường TC-504', 'Hall TC-504', 'TC-504講義室', 5, 'LECTURE_TIERED', 156, 3.0, 6.0, 'MODERATE', TRUE),
        ('TC', 'TC-505', 'Giảng đường TC-505', 'Hall TC-505', 'TC-505講義室', 5, 'LECTURE_TIERED', 156, 3.0, 6.0, 'MODERATE', TRUE),
        ('TC', 'TC-506', 'Phòng TC-506', 'Room TC-506', 'TC-506教室', 5, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-507', 'Giảng đường TC-507', 'Hall TC-507', 'TC-507講義室', 5, 'LECTURE_TIERED', 120, 4.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-508', 'Phòng TC-508', 'Room TC-508', 'TC-508教室', 5, 'CLASSROOM_COMPACT', 84, 3.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-508A', 'Phòng TC-508A', 'Room TC-508A', 'TC-508A教室', 5, 'CLASSROOM_COMPACT', 40, 2.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-509', 'Phòng TC-509', 'Room TC-509', 'TC-509教室', 5, 'CLASSROOM_COMPACT', 80, 3.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-510', 'Phòng TC-510', 'Room TC-510', 'TC-510教室', 5, 'CLASSROOM_COMPACT', 80, 3.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-511', 'Phòng TC-511', 'Room TC-511', 'TC-511教室', 5, 'CLASSROOM_COMPACT', 80, 3.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-512', 'Phòng TC-512', 'Room TC-512', 'TC-512教室', 5, 'CLASSROOM_COMPACT', 80, 3.0, 5.0, 'MODERATE', TRUE),
        ('TC', 'TC-513', 'Phòng TC-513', 'Room TC-513', 'TC-513教室', 5, 'CLASSROOM_COMPACT', 80, 3.0, 5.0, 'MODERATE', TRUE),

        -- TQB (+13 rooms: F3 1, F4 3, F5 9; F1-2 service/archive & F6-10 Design Factory/tech excluded)
        ('TQB', 'TQB-313', 'Phòng đọc luận văn TQB P.313', 'TQB Thesis Reading P.313', 'TQB論文閲覧室 P.313', 3, 'LIBRARY_STUDY', 36, 4.0, 3.0, 'QUIET', TRUE),
        ('TQB', 'TQB-411', 'Phòng đọc mở TQB P.411', 'TQB Open Reading P.411', 'TQB閲覧室 P.411', 4, 'LIBRARY_STUDY', 48, 4.0, 4.0, 'QUIET', TRUE),
        ('TQB', 'TQB-418', 'Phòng tự học TQB P.418', 'TQB Self-Study P.418', 'TQB自習室 P.418', 4, 'LIBRARY_STUDY', 48, 4.0, 4.0, 'QUIET', TRUE),
        ('TQB', 'TQB-419', 'Phòng đọc mở TQB P.419', 'TQB Open Reading P.419', 'TQB閲覧室 P.419', 4, 'LIBRARY_STUDY', 48, 4.0, 4.0, 'QUIET', TRUE),
        ('TQB', 'TQB-502', 'Phòng học nhóm TQB P.502', 'TQB Group Study P.502', 'TQBグループ学習室 P.502', 5, 'LIBRARY_GROUP', 36, 4.0, 3.0, 'COLLABORATIVE', TRUE),
        ('TQB', 'TQB-503', 'Phòng học nhóm TQB P.503', 'TQB Group Study P.503', 'TQBグループ学習室 P.503', 5, 'LIBRARY_GROUP', 36, 4.0, 3.0, 'COLLABORATIVE', TRUE),
        ('TQB', 'TQB-504', 'Phòng học nhóm TQB P.504', 'TQB Group Study P.504', 'TQBグループ学習室 P.504', 5, 'LIBRARY_GROUP', 36, 4.0, 3.0, 'COLLABORATIVE', TRUE),
        ('TQB', 'TQB-505', 'Phòng học nhóm TQB P.505', 'TQB Group Study P.505', 'TQBグループ学習室 P.505', 5, 'LIBRARY_GROUP', 36, 4.0, 3.0, 'COLLABORATIVE', TRUE),
        ('TQB', 'TQB-506', 'Phòng học nhóm TQB P.506', 'TQB Group Study P.506', 'TQBグループ学習室 P.506', 5, 'LIBRARY_GROUP', 36, 4.0, 3.0, 'COLLABORATIVE', TRUE),
        ('TQB', 'TQB-507', 'Phòng học nhóm TQB P.507', 'TQB Group Study P.507', 'TQBグループ学習室 P.507', 5, 'LIBRARY_GROUP', 36, 4.0, 3.0, 'COLLABORATIVE', TRUE),
        ('TQB', 'TQB-508', 'Phòng học nhóm TQB P.508', 'TQB Group Study P.508', 'TQBグループ学習室 P.508', 5, 'LIBRARY_GROUP', 36, 4.0, 3.0, 'COLLABORATIVE', TRUE),
        ('TQB', 'TQB-509', 'Phòng đọc chung TQB P.509', 'TQB General Reading P.509', 'TQB一般閲覧室 P.509', 5, 'LIBRARY_STUDY', 48, 4.0, 4.0, 'QUIET', TRUE),
        ('TQB', 'TQB-526', 'Phòng đọc mở TQB P.526', 'TQB Open Reading P.526', 'TQB閲覧室 P.526', 5, 'LIBRARY_STUDY', 48, 4.0, 4.0, 'QUIET', TRUE)
) AS r(building_code, code, name_vi, name_en, name_ja, floor_number, room_profile, capacity_seats, layout_width, layout_height, noise_level, has_near_window)
JOIN buildings b ON b.code = r.building_code
ON CONFLICT (code) DO NOTHING;

-- Template desks generated idempotently ONLY for the 110 estimated V22 rooms.
-- Uses strictly clean AVAILABLE / NO_OUTLET states (0 demo sessions/holds/loans/reports).
INSERT INTO desks (
    room_id, desk_code, grid_x, grid_y, elevation_level, zone,
    has_outlet, status, total_ports, free_ports, extension_cord_recommended, last_verified_at
)
SELECT rm.id,
       CHR(64 + c) || r::TEXT,
       c::DOUBLE PRECISION,
       r::DOUBLE PRECISION,
       CASE
           WHEN rm.room_profile = 'LECTURE_TIERED' THEN (r - 1) * 0.08
           ELSE 0.0
       END AS elevation_level,
       spec.zone,
       (spec.zone <> 'CENTER_NO_OUTLET') AS has_outlet,
       CASE WHEN spec.zone <> 'CENTER_NO_OUTLET' THEN 'AVAILABLE' ELSE 'NO_OUTLET' END AS status,
       spec.ports AS total_ports,
       spec.ports AS free_ports,
       (spec.zone = 'CENTER_NO_OUTLET' OR (rm.room_profile IN ('LECTURE_TIERED', 'CLASSROOM_COMPACT') AND r >= rm.layout_height::INTEGER - 1)) AS extension_cord_recommended,
       CASE WHEN spec.zone <> 'CENTER_NO_OUTLET' THEN NOW() ELSE NULL END AS last_verified_at
FROM rooms rm
CROSS JOIN LATERAL generate_series(1, rm.layout_width::INTEGER) AS c
CROSS JOIN LATERAL generate_series(1, rm.layout_height::INTEGER) AS r
CROSS JOIN LATERAL (
    SELECT
        CASE
            WHEN rm.room_profile = 'LIBRARY_GROUP' THEN
                CASE
                    WHEN c = 1 THEN 'WALL_OUTLET'
                    WHEN c = rm.layout_width::INTEGER AND rm.has_near_window THEN 'WINDOW_OUTLET'
                    ELSE 'CENTER_NO_OUTLET'
                END
            WHEN rm.room_profile = 'LIBRARY_STUDY' THEN
                CASE
                    WHEN c = 1 THEN 'WALL_OUTLET'
                    WHEN c = rm.layout_width::INTEGER AND rm.has_near_window THEN 'WINDOW_OUTLET'
                    ELSE 'CENTER_NO_OUTLET'
                END
            WHEN rm.room_profile = 'LECTURE_TIERED' THEN
                CASE
                    WHEN c = 1 THEN 'WALL_OUTLET'
                    WHEN c = rm.layout_width::INTEGER AND rm.has_near_window THEN 'WINDOW_OUTLET'
                    ELSE 'CENTER_NO_OUTLET'
                END
            WHEN rm.layout_width::INTEGER >= 3 THEN
                CASE
                    WHEN c = 1 AND r <= 3 THEN 'WALL_OUTLET'
                    WHEN c = rm.layout_width::INTEGER AND rm.has_near_window AND r <= 3 THEN 'WINDOW_OUTLET'
                    ELSE 'CENTER_NO_OUTLET'
                END
            ELSE
                CASE
                    WHEN c = 1 AND r <= 2 THEN 'WALL_OUTLET'
                    WHEN c = rm.layout_width::INTEGER AND rm.has_near_window AND r IN (1, 3) THEN 'WINDOW_OUTLET'
                    ELSE 'CENTER_NO_OUTLET'
                END
        END AS zone,
        CASE
            WHEN rm.room_profile = 'LIBRARY_GROUP' THEN
                CASE
                    WHEN c = 1 THEN 4
                    WHEN c = rm.layout_width::INTEGER AND rm.has_near_window THEN 3
                    ELSE 0
                END
            WHEN rm.room_profile = 'LIBRARY_STUDY' THEN
                CASE
                    WHEN c = 1 THEN 2
                    WHEN c = rm.layout_width::INTEGER AND rm.has_near_window THEN 3
                    ELSE 0
                END
            WHEN rm.room_profile = 'LECTURE_TIERED' THEN
                CASE
                    WHEN c = 1 THEN 2
                    WHEN c = rm.layout_width::INTEGER AND rm.has_near_window THEN 2
                    ELSE 0
                END
            WHEN rm.layout_width::INTEGER >= 3 THEN
                CASE
                    WHEN (c = 1 AND r <= 3) OR (c = rm.layout_width::INTEGER AND rm.has_near_window AND r <= 3) THEN 2
                    ELSE 0
                END
            ELSE
                CASE
                    WHEN (c = 1 AND r <= 2) OR (c = rm.layout_width::INTEGER AND rm.has_near_window AND r IN (1, 3)) THEN 2
                    ELSE 0
                END
        END AS ports
) AS spec
WHERE rm.is_estimated = TRUE
  AND NOT EXISTS (
      SELECT 1
      FROM desks existing_d
      WHERE existing_d.room_id = rm.id
        AND existing_d.desk_code = CHR(64 + c) || r::TEXT
  );

-- Outlet ports generated idempotently with 100% consistency (desks.free_ports = count AVAILABLE ports).
INSERT INTO outlet_ports (desk_id, port_index, outlet_type, status)
SELECT d.id,
       idx,
       CASE
           WHEN r.room_profile IN ('LIBRARY_STUDY', 'LIBRARY_GROUP') AND idx >= 2 THEN 'USB_C'
           WHEN d.zone = 'WINDOW_OUTLET' AND idx = 2 THEN 'THREE_PIN'
           WHEN r.room_profile = 'LIBRARY_GROUP' AND idx = 1 THEN 'THREE_PIN'
           ELSE 'TWO_PIN'
       END,
       'AVAILABLE'
FROM desks d
JOIN rooms r ON r.id = d.room_id
CROSS JOIN LATERAL generate_series(1, d.total_ports) AS idx
WHERE r.is_estimated = TRUE
  AND d.has_outlet = TRUE
  AND d.total_ports > 0
  AND NOT EXISTS (
      SELECT 1
      FROM outlet_ports existing_op
      WHERE existing_op.desk_id = d.id
        AND existing_op.port_index = idx
  );

ANALYZE rooms;
ANALYZE desks;
ANALYZE outlet_ports;
