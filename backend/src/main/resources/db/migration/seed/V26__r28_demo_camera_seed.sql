-- Round 28 DML seed: calibrated DEMO camera for D4-201 and initial UNMONITORED desk states.

INSERT INTO room_cameras (
    room_id,
    camera_code,
    source_kind,
    enabled,
    blur_enforced,
    notice_text_vi,
    notice_text_en,
    notice_text_ja,
    loop_duration_ms,
    loop_epoch_at,
    last_heartbeat_at,
    health_status,
    updated_by
)
SELECT r.id,
       'CAM-D4-201',
       'DEMO',
       TRUE,
       TRUE,
       'Chế độ mô phỏng camera: chỉ phát hiện bàn trống bằng AI, không nhận diện khuôn mặt và không lưu hình ảnh/video theo Luật 91/2025/QH15.',
       'Demo camera mode: AI desk occupancy detection only; no facial recognition and zero image or video storage under Law 91/2025/QH15.',
       'デモカメラモード：AIによる空席検知のみを行い、個人識別や映像・画像の保存は一切行いません。',
       32800,
       NULL,
       NULL,
       'OFFLINE',
       'system_seed'
FROM rooms r
WHERE r.code = 'D4-201';

INSERT INTO vision_desk_states (
    desk_id,
    camera_id,
    monitored,
    vision_status,
    confidence,
    polygon_json,
    last_event_seq,
    observed_at,
    free_since,
    advisory_flag
)
SELECT d.id,
       rc.id,
       FALSE,
       'UNMONITORED',
       NULL,
       NULL,
       0,
       NULL,
       NULL,
       NULL
FROM desks d
JOIN rooms r ON r.id = d.room_id
JOIN room_cameras rc ON rc.room_id = r.id
WHERE r.code = 'D4-201'
ORDER BY d.desk_code ASC;
