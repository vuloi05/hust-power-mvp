-- Round 28B DML seed: update CAM-D4-201 loop duration (85.006s) and trilingual AIRC-SMARTCLASS attribution notices.

UPDATE room_cameras
SET loop_duration_ms = 85006,
    notice_text_vi = 'Video minh họa (không phải camera HUST — dùng theo sự đồng ý của tác giả theo báo cáo của chủ dự án): Van Anh Nguyen Thi, Tu Chu Pham Dinh, Son Le Hoang; AIRC-SMARTCLASS, CC BY 4.0. Chỉ phát hiện bàn trống bằng AI, không nhận diện khuôn mặt hay lưu khung hình.',
    notice_text_en = 'Sample footage only (NOT a HUST camera — used by permission as reported by the owner): Van Anh Nguyen Thi, Tu Chu Pham Dinh, Son Le Hoang; AIRC-SMARTCLASS, CC BY 4.0. AI desk occupancy detection only; no facial recognition and zero frame storage.',
    notice_text_ja = '参考デモ映像（HUSTのカメラではありません — プロジェクト所有者の報告に基づく許諾使用）：Van Anh Nguyen Thi, Tu Chu Pham Dinh, Son Le Hoang; AIRC-SMARTCLASS, CC BY 4.0。AIによる空席検知のみを行い、顔認証や映像保存は一切行いません。',
    updated_at = NOW()
WHERE camera_code = 'CAM-D4-201';
