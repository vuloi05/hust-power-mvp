-- Round 28 DDL: room_cameras, vision_desk_states, vision_audit_events (schema only, zero DML).

CREATE TABLE room_cameras (
    id BIGSERIAL PRIMARY KEY,
    room_id BIGINT NOT NULL UNIQUE REFERENCES rooms(id) ON DELETE CASCADE,
    camera_code VARCHAR(32) NOT NULL UNIQUE,
    source_kind VARCHAR(32) NOT NULL
        CONSTRAINT chk_room_cameras_source_kind CHECK (source_kind IN ('DEMO', 'AUTHORIZED_CAMERA')),
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    blur_enforced BOOLEAN NOT NULL DEFAULT TRUE,
    notice_text_vi VARCHAR(500) NOT NULL,
    notice_text_en VARCHAR(500) NOT NULL,
    notice_text_ja VARCHAR(500) NOT NULL,
    loop_duration_ms BIGINT
        CONSTRAINT chk_room_cameras_loop_duration_positive CHECK (loop_duration_ms IS NULL OR loop_duration_ms > 0),
    loop_epoch_at TIMESTAMPTZ,
    last_heartbeat_at TIMESTAMPTZ,
    health_status VARCHAR(32) NOT NULL DEFAULT 'OFFLINE'
        CONSTRAINT chk_room_cameras_health_status CHECK (health_status IN ('ONLINE', 'DEGRADED', 'OFFLINE', 'DISABLED')),
    updated_by VARCHAR(64),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE vision_desk_states (
    desk_id BIGINT PRIMARY KEY REFERENCES desks(id) ON DELETE CASCADE,
    camera_id BIGINT NOT NULL REFERENCES room_cameras(id) ON DELETE CASCADE,
    monitored BOOLEAN NOT NULL DEFAULT FALSE,
    vision_status VARCHAR(32) NOT NULL DEFAULT 'UNMONITORED'
        CONSTRAINT chk_vision_desk_states_status CHECK (
            vision_status IN ('OCCUPIED', 'FREE', 'UNKNOWN', 'UNMONITORED')
        ),
    confidence NUMERIC(4, 3)
        CONSTRAINT chk_vision_desk_states_confidence CHECK (
            confidence IS NULL OR (confidence >= 0 AND confidence <= 1)
        ),
    polygon_json TEXT,
    last_event_seq BIGINT NOT NULL DEFAULT 0
        CONSTRAINT chk_vision_desk_states_seq_non_negative CHECK (last_event_seq >= 0),
    observed_at TIMESTAMPTZ,
    free_since TIMESTAMPTZ,
    advisory_flag VARCHAR(64),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE vision_audit_events (
    id BIGSERIAL PRIMARY KEY,
    camera_id BIGINT NOT NULL REFERENCES room_cameras(id) ON DELETE CASCADE,
    room_code VARCHAR(32) NOT NULL,
    actor_username VARCHAR(64) NOT NULL,
    action VARCHAR(32) NOT NULL
        CONSTRAINT chk_vision_audit_events_action CHECK (action IN ('ENABLE', 'DISABLE')),
    reason VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX ix_vision_desk_states_camera_id
    ON vision_desk_states (camera_id);

CREATE INDEX ix_vision_audit_events_room_created
    ON vision_audit_events (room_code, created_at DESC);

CREATE INDEX ix_room_cameras_active_heartbeat
    ON room_cameras (last_heartbeat_at)
    WHERE enabled = TRUE AND health_status IN ('ONLINE', 'DEGRADED');
