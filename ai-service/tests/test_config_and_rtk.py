"""Tests for Settings key auto-discovery and RtkCompressor."""

import json
import os
from contextlib import asynccontextmanager

import pytest
from pydantic import ValidationError

from app.config import Settings, _split_key_entries
from app.core.rtk import RtkCompressor


def _clear_provider_env(monkeypatch) -> None:
    prefixes = (
        "GROQ_API_KEY",
        "OPENROUTER_API_KEY",
        "ORCAROUTER_API_KEY",
        "GROQ_KEYS",
        "OPENROUTER_KEYS",
        "ORCAROUTER_KEYS",
    )
    for key_name in list(os.environ):
        if any(key_name == prefix or key_name.startswith(f"{prefix}_") for prefix in prefixes):
            monkeypatch.delenv(key_name, raising=False)


def test_dynamic_key_discovery_deduplicates_and_strips(monkeypatch) -> None:
    _clear_provider_env(monkeypatch)
    monkeypatch.setenv("GROQ_API_KEY", " gsk_key_1 ")
    monkeypatch.setenv("GROQ_API_KEY_2", "gsk_key_2")
    monkeypatch.setenv("GROQ_API_KEY_3", "gsk_key_1")
    monkeypatch.setenv("GROQ_API_KEY_11", "gsk_key_11")
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-or-1")
    monkeypatch.setenv("OPENROUTER_API_KEY_6", "sk-or-6")
    monkeypatch.setenv("ORCAROUTER_API_KEY", " orca-key-1 ")
    monkeypatch.setenv("ORCAROUTER_API_KEY_2", "orca-key-2")
    monkeypatch.setenv("ORCAROUTER_API_KEY_3", "orca-key-1")
    monkeypatch.setenv("ORCAROUTER_API_KEY_6", "orca-key-6")

    cfg = Settings()
    assert cfg.groq_keys == ["gsk_key_1", "gsk_key_2", "gsk_key_11"]
    assert cfg.openrouter_keys == ["sk-or-1", "sk-or-6"]
    assert cfg.orcarouter_keys == ["orca-key-1", "orca-key-2", "orca-key-6"]
    assert cfg.PORT == 8000
    assert cfg.ORCAROUTER_MODEL == "deepseek/deepseek-v4-flash-free"
    assert cfg.ORCAROUTER_MODEL_FALLBACK == "tencent/hy4-preview-free"


def test_dynamic_key_discovery_natural_numeric_order(monkeypatch) -> None:
    _clear_provider_env(monkeypatch)
    monkeypatch.setenv("GROQ_API_KEY_11", "gsk_11")
    monkeypatch.setenv("GROQ_API_KEY_10", "gsk_10")
    monkeypatch.setenv("GROQ_API_KEY_2", "gsk_2")
    monkeypatch.setenv("GROQ_API_KEY_9", "gsk_9")
    monkeypatch.setenv("GROQ_API_KEY_1", "gsk_1")
    monkeypatch.setenv("GROQ_API_KEY", "gsk_base")

    cfg = Settings()
    assert cfg.groq_keys == ["gsk_base", "gsk_1", "gsk_2", "gsk_9", "gsk_10", "gsk_11"]


def test_dynamic_key_discovery_lists_plural_quotes_and_dedup(monkeypatch) -> None:
    _clear_provider_env(monkeypatch)
    monkeypatch.setenv("GROQ_API_KEY", '"gsk_1, , gsk_2"')
    monkeypatch.setenv("GROQ_API_KEYS", '"gsk_3", \'gsk_2\'\n"gsk_4"')
    monkeypatch.setenv("GROQ_KEYS", " gsk_5 , gsk_3 \n  \n 'gsk_6' ")
    monkeypatch.setenv("OPENROUTER_API_KEY", " or1 , , or2 ")
    monkeypatch.setenv("OPENROUTER_KEYS", "or2\nor3")
    monkeypatch.setenv("ORCAROUTER_API_KEYS", "'orca_a', \"orca_b\"")

    cfg = Settings()
    assert cfg.groq_keys == ["gsk_1", "gsk_2", "gsk_3", "gsk_4", "gsk_5", "gsk_6"]
    assert cfg.openrouter_keys == ["or1", "or2", "or3"]
    assert cfg.orcarouter_keys == ["orca_a", "orca_b"]


def test_dynamic_key_discovery_isolates_non_key_prefix_vars(monkeypatch) -> None:
    _clear_provider_env(monkeypatch)
    monkeypatch.setenv("GROQ_MODEL", "openai/gpt-oss-120b")
    monkeypatch.setenv("GROQ_API_URL", "https://api.groq.com/openai/v1/chat/completions")
    monkeypatch.setenv("GROQ_REASONING_EFFORT_DEFAULT", "medium")
    monkeypatch.setenv("OPENROUTER_MODEL", "nvidia/nemotron-3-ultra-550b-a55b:free")
    monkeypatch.setenv("ORCAROUTER_API_URL", "https://api.orcarouter.ai/v1/chat/completions")
    monkeypatch.setenv("GROQ_API_KEY", "gsk_only")

    cfg = Settings()
    assert cfg.groq_keys == ["gsk_only"]
    assert cfg.openrouter_keys == []
    assert cfg.orcarouter_keys == []


def test_dynamic_key_discovery_explicit_settings_override_env(monkeypatch) -> None:
    _clear_provider_env(monkeypatch)
    monkeypatch.setenv("GROQ_API_KEY", "old_base_key")
    monkeypatch.setenv("GROQ_API_KEY_2", "gsk_k2")

    cleared = Settings(GROQ_API_KEY="")
    assert cleared.groq_keys == ["gsk_k2"]

    replaced = Settings(GROQ_API_KEY="new_base_key, gsk_k2")
    assert replaced.groq_keys == ["new_base_key", "gsk_k2"]


def test_dynamic_key_discovery_nested_quote_wrapped_lists(monkeypatch) -> None:
    _clear_provider_env(monkeypatch)
    assert _split_key_entries('\'"k3", "k4"\'') == ["k3", "k4"]
    assert _split_key_entries("\"'k3', 'k4'\"") == ["k3", "k4"]
    assert _split_key_entries('"k1", "k2"') == ["k1", "k2"]
    assert _split_key_entries("'k1', 'k2'") == ["k1", "k2"]
    assert _split_key_entries('"k1, k2"') == ["k1", "k2"]
    assert _split_key_entries("'k1, k2'") == ["k1", "k2"]

    monkeypatch.setenv("ORCAROUTER_API_KEY", '\'"orca_3", "orca_4"\'')
    cfg = Settings(
        GROQ_API_KEY='\'"k3", "k4"\'',
        OPENROUTER_API_KEY="\"'or_3', 'or_4'\"",
    )
    assert cfg.groq_keys == ["k3", "k4"]
    assert cfg.openrouter_keys == ["or_3", "or_4"]
    assert cfg.orcarouter_keys == ["orca_3", "orca_4"]


def test_rtk_compressor_minifies_json_ansi_and_tracks_delta() -> None:
    rtk = RtkCompressor()
    raw = (
        "\x1b[32m{\n"
        '  "room":   "D9-306",\n'
        '  "freePorts":   4,\n'
        '  "hash": "a1b2c3d4e5f678901234567890abcdef12345678"\n'
        "}\x1b[0m\n"
        "========================================\n"
    )
    compressed = rtk.compress(raw)
    assert "\x1b[" not in compressed
    assert "D9-306" in compressed
    assert rtk.total_compressions == 1
    assert rtk.total_chars_saved > 0

    chars_delta, comp_delta = rtk.consume_pending_delta()
    assert chars_delta == rtk.total_chars_saved
    assert comp_delta == 1
    assert rtk.consume_pending_delta() == (0, 0)


async def test_rtk_save_to_db_does_not_call_commit(monkeypatch) -> None:
    rtk = RtkCompressor()
    rtk.compress('{\n  "a": 1,\n  "b": 2\n}')

    executed_sql: list[str] = []

    class FakeCursor:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return False

        async def execute(self, sql: str, _params=None):
            executed_sql.append(sql)

    class FakeConn:
        def cursor(self):
            return FakeCursor()

        async def commit(self):
            raise AssertionError("save_to_db must not call conn.commit() when autocommit=True")

    @asynccontextmanager
    async def fake_conn_ctx():
        yield FakeConn()

    monkeypatch.setattr("app.core.rtk.get_db_connection", fake_conn_ctx)
    await rtk.save_to_db()
    assert len(executed_sql) == 1
    assert "INSERT INTO rtk_stats" in executed_sql[0]


def test_rtk_compressor_preserves_valid_json_over_2400_chars_and_utc_z_suffix() -> None:
    rtk = RtkCompressor()
    desks = [
        {
            "id": i,
            "deskCode": f"D{i:02d}",
            "zoneType": "WALL_OUTLET",
            "status": "AVAILABLE",
            "hasOutlet": True,
            "freePorts": 2,
            "checkedInAt": "2026-12-03T09:44:00.123456Z",
            "localAt": "2026-12-03T16:44:00.987654+07:00",
            "notes": f"Desk #{i} near window with dual 2-pin and USB-C power outlets",
        }
        for i in range(1, 35)
    ]
    raw = json.dumps({"room": {"code": "D9-306", "buildingCode": "D9"}, "desks": desks}, indent=2)
    assert len(raw) > 2400

    compressed = rtk.compress(raw, max_chars=2400, max_lines=40)
    assert len(compressed) <= 2400
    parsed = json.loads(compressed)
    assert parsed["room"]["code"] == "D9-306"
    assert parsed["_desksTotalCount"] == 34
    assert parsed["_desksOmittedCount"] >= 1
    assert len(parsed["desks"]) >= 1
    first_desk = parsed["desks"][0]
    assert first_desk["checkedInAt"] == "2026-12-03T09:44:00Z"
    assert first_desk["localAt"] == "2026-12-03T16:44:00+07:00"


def test_settings_url_validation_blocks_ssrf_schemes_and_userinfo() -> None:
    with pytest.raises(ValidationError):
        Settings(GROQ_API_URL="http://api.groq.com/openai/v1/chat/completions")
    with pytest.raises(ValidationError):
        Settings(OPENROUTER_API_URL="https://user:pass@openrouter.ai/api/v1/chat/completions")
    with pytest.raises(ValidationError):
        Settings(ORCAROUTER_API_URL="file:///etc/passwd")
    with pytest.raises(ValidationError):
        Settings(BACKEND_BASE_URL="ftp://backend:8080")
    with pytest.raises(ValidationError):
        Settings(BACKEND_BASE_URL="http://admin:secret@backend:8080")

    valid = Settings(
        BACKEND_BASE_URL="http://localhost:8080",
        GROQ_API_URL="https://api.groq.com/openai/v1/chat/completions",
    )
    assert valid.BACKEND_BASE_URL == "http://localhost:8080"


def test_safe_defaults_and_max_restock_delta_bounds(monkeypatch) -> None:
    monkeypatch.delenv("HUST_POWER_DEMO_SEED_AUTH_ENABLED", raising=False)
    monkeypatch.delenv("HUST_POWER_MAX_RESTOCK_DELTA", raising=False)

    defaults = Settings()
    assert defaults.HUST_POWER_DEMO_SEED_AUTH_ENABLED is False
    assert defaults.HUST_POWER_MAX_RESTOCK_DELTA == 50

    assert Settings(HUST_POWER_MAX_RESTOCK_DELTA=1).HUST_POWER_MAX_RESTOCK_DELTA == 1
    assert Settings(HUST_POWER_MAX_RESTOCK_DELTA=500).HUST_POWER_MAX_RESTOCK_DELTA == 500
    for bad_delta in (0, -5, 501):
        with pytest.raises(ValidationError):
            Settings(HUST_POWER_MAX_RESTOCK_DELTA=bad_delta)

    _clear_provider_env(monkeypatch)
    monkeypatch.setenv("GROQ_API_KEY", "gsk_primary")
    monkeypatch.setenv("GROQ_API_KEYS", "gsk_pool_1, gsk_pool_2")
    monkeypatch.setenv("OPENROUTER_API_KEYS", "sk-or-pool-1,sk-or-pool-2")
    monkeypatch.setenv("ORCAROUTER_API_KEYS", "sk-orca-pool-1, sk-orca-pool-2")
    multi_cfg = Settings()
    assert multi_cfg.groq_keys == ["gsk_primary", "gsk_pool_1", "gsk_pool_2"]
    assert multi_cfg.openrouter_keys == ["sk-or-pool-1", "sk-or-pool-2"]
    assert multi_cfg.orcarouter_keys == ["sk-orca-pool-1", "sk-orca-pool-2"]


def test_cors_allowed_origins_defaults_and_empty_fallback(monkeypatch) -> None:
    monkeypatch.delenv("HUST_POWER_CORS_ALLOWED_ORIGINS", raising=False)
    defaults = Settings()
    assert defaults.cors_allowed_origins == [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]

    empty_cfg = Settings(HUST_POWER_CORS_ALLOWED_ORIGINS="  , * , ")
    assert empty_cfg.cors_allowed_origins == [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]

