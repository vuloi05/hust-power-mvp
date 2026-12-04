"""Tests for 9Router key rotation, cooldown jitter, fast-failover, Groq reasoning fix, CoT & SSE."""

import asyncio
import json
from collections.abc import AsyncIterator
from typing import Any

import httpx

from app.core.llm_router import LlmRouter, RouterModelConfig, _consume_stream_think_filter
from app.services.config_service import AiConfigView


class FakeClock:
    def __init__(self, initial: float = 1_000_000.0) -> None:
        self.now = initial

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


def _make_ok_response(content: str, *, prompt_tokens: int = 12, completion_tokens: int = 8) -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "id": "chatcmpl-1",
            "object": "chat.completion",
            "choices": [
                {
                    "index": 0,
                    "message": {"role": "assistant", "content": content},
                    "finish_reason": "stop",
                }
            ],
            "usage": {
                "prompt_tokens": prompt_tokens,
                "completion_tokens": completion_tokens,
                "total_tokens": prompt_tokens + completion_tokens,
            },
        },
    )


async def test_usage_balanced_rotation_and_groq_lowercase_reasoning() -> None:
    clock = FakeClock()
    seen_payloads: list[dict[str, Any]] = []
    seen_auths: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_auths.append(request.headers["Authorization"])
        seen_payloads.append(json.loads(request.content.decode("utf-8")))
        return _make_ok_response("Phòng D9-306 còn 4 cổng.")

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    router = LlmRouter(
        http_client=client,
        clock=clock,
        groq_keys=["gsk_key_1", "gsk_key_2"],
        openrouter_keys=["sk-or-1"],
    )
    cfg = RouterModelConfig(
        primary_provider="groq",
        groq_model="qwen/qwen3.8-27b",
        groq_model_fallback="openai/gpt-oss-120b",
        reasoning_effort="high",
    )

    await router.complete([{"role": "user", "content": "Hi"}], reasoning_effort="high", router_config=cfg)
    await router.complete([{"role": "user", "content": "Hi2"}], reasoning_effort="high", router_config=cfg)

    assert seen_auths == ["Bearer gsk_key_1", "Bearer gsk_key_2"]
    assert seen_payloads[0]["reasoning_effort"] == "high"
    assert seen_payloads[0]["reasoning_format"] == "hidden"


async def test_429_413_jitter_cooldown_and_401_dead_key() -> None:
    clock = FakeClock()
    seen_auths: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        auth = request.headers["Authorization"]
        seen_auths.append(auth)
        if auth == "Bearer gsk_1":
            return httpx.Response(429, headers={"retry-after": "30"}, text="Rate limited")
        if auth == "Bearer gsk_2":
            return httpx.Response(401, text="Invalid API key")
        return _make_ok_response("OK from key 3")

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    router = LlmRouter(
        http_client=client,
        clock=clock,
        groq_keys=["gsk_1", "gsk_2", "gsk_3"],
        openrouter_keys=[],
    )

    res = await router.complete([{"role": "user", "content": "test"}])
    assert res is not None
    assert res["choices"][0]["message"]["content"] == "OK from key 3"
    assert seen_auths == ["Bearer gsk_1", "Bearer gsk_2", "Bearer gsk_3"]

    groq_provider = router.providers["groq"]
    assert groq_provider.keys[0].rate_limit_count == 1
    assert 24.0 <= (groq_provider.keys[0].available_at - clock.now) <= 36.0
    assert groq_provider.keys[1].is_dead is True
    # 401 dead status propagates to sibling groq_fallback tier
    assert router.providers["groq_fallback"].keys[1].is_dead is True


async def test_404_fast_failover_breaks_immediately_to_next_tier() -> None:
    clock = FakeClock()
    calls: list[tuple[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        calls.append((str(request.url), body["model"]))
        if body["model"] == "broken/model":
            return httpx.Response(404, json={"error": {"message": "Model not found"}})
        return _make_ok_response("Recovered on fallback tier")

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    router = LlmRouter(
        http_client=client,
        clock=clock,
        groq_keys=["gsk_1", "gsk_2", "gsk_3", "gsk_4", "gsk_5"],
        openrouter_keys=["sk-or-1"],
    )
    cfg = RouterModelConfig(
        primary_provider="groq",
        groq_model="broken/model",
        groq_model_fallback="qwen/qwen3.8-27b",
    )

    res = await router.complete([{"role": "user", "content": "hi"}], router_config=cfg)
    assert res is not None
    assert res["_9router"]["status"] == "FAILOVER"
    assert res["_9router"]["model"] == "qwen/qwen3.8-27b"
    # Must NOT retry all 5 keys on broken/model — breaks after first 404
    assert len([c for c in calls if c[1] == "broken/model"]) == 1


async def test_failed_generation_rehydration_and_cot_multilingual_strip() -> None:
    clock = FakeClock()

    def handler(_request: httpx.Request) -> httpx.Response:
        failed_xml = (
            "<tool_call><function=get_room_map><parameter=roomCode>D9-306</parameter></function></tool_call>"
        )
        return httpx.Response(
            400,
            json={
                "error": {
                    "message": "Failed to call a function",
                    "failed_generation": failed_xml,
                }
            },
        )

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    router = LlmRouter(http_client=client, clock=clock, groq_keys=["gsk_1"], openrouter_keys=[])
    res = await router.complete([{"role": "user", "content": "Xem phong D9-306"}])
    assert res is not None
    tc = res["choices"][0]["message"]["tool_calls"][0]
    assert tc["function"]["name"] == "get_room_map"
    assert json.loads(tc["function"]["arguments"]) == {"roomCode": "D9-306"}

    vi_cot = "Here's a thinking process:\n1. Analyze user need\n---\nPhòng D9-306 hiện còn 3 ổ cắm."
    assert router.strip_thinking_and_cot(vi_cot) == "Phòng D9-306 hiện còn 3 ổ cắm."

    en_cot = (
        "Let me think through this step by step.\n\n"
        "1. **Analyze** the building.\n\n"
        "Room D9-306 currently has 3 free USB-C ports."
    )
    assert router.strip_thinking_and_cot(en_cot) == "Room D9-306 currently has 3 free USB-C ports."

    ja_cot = (
        "<think>ユーザーは空きコンセントを探しています</think>D9-306室には現在3つの空きコンセントがあります。"
    )
    assert router.strip_thinking_and_cot(ja_cot) == "D9-306室には現在3つの空きコンセントがあります。"


async def test_complete_stream_includes_usage_and_filters_think_tags() -> None:
    clock = FakeClock()
    seen_payloads: list[dict[str, Any]] = []

    sse_body = (
        'data: {"choices":[{"delta":{"content":"<subconscious_stream>plan"}}]}\n\n'
        'data: {"choices":[{"delta":{"content":"ing</subconscious_stream>Xin chao"}}]}\n\n'
        'data: {"choices":[{"delta":{"content":" sinh vien!"}}]}\n\n'
        'data: {"choices":[],"usage":{"prompt_tokens":45,"completion_tokens":12,"total_tokens":57}}\n\n'
        "data: [DONE]\n\n"
    )

    def handler(request: httpx.Request) -> httpx.Response:
        seen_payloads.append(json.loads(request.content.decode("utf-8")))
        return httpx.Response(200, text=sse_body, headers={"content-type": "text/event-stream"})

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    router = LlmRouter(http_client=client, clock=clock, groq_keys=["gsk_1"], openrouter_keys=[])

    events = [
        ev
        async for ev in router.complete_stream(
            [{"role": "user", "content": "Hello"}],
            reasoning_effort="medium",
        )
    ]

    assert seen_payloads[0]["stream"] is True
    assert seen_payloads[0]["stream_options"] == {"include_usage": True}

    deltas = "".join(ev["text"] for ev in events if ev["type"] == "delta")
    assert "<subconscious_stream>" not in deltas
    assert "planning" not in deltas
    assert deltas == "Xin chao sinh vien!"

    meta = next(ev for ev in events if ev["type"] == "meta")
    assert meta["usage"] == {"prompt_tokens": 45, "completion_tokens": 12, "total_tokens": 57}
    assert meta["_9router"]["status"] == "SUCCESS"


async def test_tier_full_cooldown_skips_to_available_tier_and_falls_back_when_all_cooled() -> None:
    clock = FakeClock()
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        model = body["model"]
        calls.append(model)
        if model == "tier1-model":
            return httpx.Response(429, headers={"retry-after": "30"}, text="Rate limited")
        if body.get("stream"):
            usage_line = (
                'data: {"choices":[],"usage":'
                '{"prompt_tokens":10,"completion_tokens":4,"total_tokens":14}}\n\n'
            )
            sse = (
                'data: {"choices":[{"delta":{"content":"Stream from tier2"}}]}\n\n'
                f"{usage_line}"
                "data: [DONE]\n\n"
            )
            return httpx.Response(200, text=sse, headers={"content-type": "text/event-stream"})
        return _make_ok_response("OK from tier2")

    keys_7 = [f"gsk_{i}" for i in range(1, 8)]
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    router = LlmRouter(http_client=client, clock=clock, groq_keys=keys_7, openrouter_keys=[])
    cfg = RouterModelConfig(
        primary_provider="groq",
        groq_model="tier1-model",
        groq_model_fallback="tier2-model",
    )

    # First call hits 429 on all 7 tier1 keys, then succeeds on tier2
    res1 = await router.complete([{"role": "user", "content": "first"}], router_config=cfg)
    assert res1 is not None
    assert res1["_9router"]["tier_name"] == "groq_fallback"
    assert calls.count("tier1-model") == 7

    # 1s later: tier1 is still in full cooldown, tier2 has available keys -> 0 calls to tier1
    clock.advance(1.0)
    calls.clear()
    res2 = await router.complete([{"role": "user", "content": "second"}], router_config=cfg)
    assert res2 is not None
    assert res2["_9router"]["tier_name"] == "groq_fallback"
    assert res2["_9router"]["status"] == "FAILOVER"
    assert calls == ["tier2-model"]

    # Same fast-skip behavior for complete_stream()
    calls.clear()
    stream_events = [
        ev async for ev in router.complete_stream([{"role": "user", "content": "s"}], router_config=cfg)
    ]
    assert "".join(ev["text"] for ev in stream_events if ev["type"] == "delta") == "Stream from tier2"
    assert calls == ["tier2-model"]

    # When ALL tiers are in full cooldown, fallback picks earliest available_at key on tier1
    for k in router.providers["groq_fallback"].keys:
        k.available_at = clock.now + 60.0
    calls.clear()

    def recover_handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        calls.append(body["model"])
        return _make_ok_response("Recovered from earliest cooldown")

    router._http_client_override = httpx.AsyncClient(transport=httpx.MockTransport(recover_handler))
    res3 = await router.complete([{"role": "user", "content": "third"}], router_config=cfg)
    assert res3 is not None
    assert calls == ["tier1-model"]


def test_strip_thinking_and_cot_short_en_bullet_and_valid_preservation() -> None:
    short_en = "Here's my thinking process:\n1. Analyze the request\n\nD9-306 is free."
    assert LlmRouter.strip_thinking_and_cot(short_en) == "D9-306 is free."

    bullet_en = "Let me break this down:\n1. Analyze D9\n\n- D9-306: 4 free ports\n- D9-501: 2 free ports"
    assert LlmRouter.strip_thinking_and_cot(bullet_en) == "- D9-306: 4 free ports\n- D9-501: 2 free ports"

    numbered_en = "Here's my thinking process:\n1. Check rooms\n\n1. D9-306: 4 ports\n2. D9-501: 2 ports"
    assert LlmRouter.strip_thinking_and_cot(numbered_en) == "1. D9-306: 4 ports\n2. D9-501: 2 ports"

    single_nl_en = "Here's my thinking process:\n1. Analyze the request\nD9-306 is free."
    assert LlmRouter.strip_thinking_and_cot(single_nl_en) == "D9-306 is free."

    # Valid short/long vi/en/ja responses without CoT preamble must remain untouched
    for valid in (
        "D9-306 is free.",
        "- D9-306: 4 free ports",
        "1. D9-306: 4 free ports",
        "Phòng D9-306 còn 4 ổ cắm.",
        "D9-306には空きコンセントが4つあります。",
    ):
        assert LlmRouter.strip_thinking_and_cot(valid) == valid


async def test_stream_attribute_tags_math_and_plaintext_cot_buffer() -> None:
    # Direct _consume_stream_think_filter checks
    assert _consume_stream_think_filter('<think type="cot">secret</think>OK < 5', False) == (
        "OK < 5",
        "",
        False,
    )

    # Split <think type="cot"> across chunks + math expression "OK < 5"
    sse_attr = (
        'data: {"choices":[{"delta":{"content":"<think ty"}}]}\n\n'
        'data: {"choices":[{"delta":{"content":"pe=\\"cot\\">secret"}}]}\n\n'
        'data: {"choices":[{"delta":{"content":"</thi"}}]}\n\n'
        'data: {"choices":[{"delta":{"content":"nk>OK < 5"}}]}\n\n'
        "data: [DONE]\n\n"
    )
    client_attr = httpx.AsyncClient(
        transport=httpx.MockTransport(
            lambda _req: httpx.Response(200, text=sse_attr, headers={"content-type": "text/event-stream"})
        )
    )
    router_attr = LlmRouter(http_client=client_attr, groq_keys=["gsk_1"], openrouter_keys=[])
    events_attr = [ev async for ev in router_attr.complete_stream([{"role": "user", "content": "x"}])]
    assert "".join(ev["text"] for ev in events_attr if ev["type"] == "delta") == "OK < 5"

    # Plain-text CoT preamble > 220 chars streamed across chunks must NOT leak into delta events
    long_cot_chunks = [
        "Here's my thinking process:\n",
        "1. Analyze the student's question about power outlets in D9 and TC buildings. ",
        "I need to check the current shift CA_2 and inspect room availability carefully " * 2,
        "\n\nRoom D9-306 currently has 4 free USB-C ports",
        " and is quiet for study.",
    ]
    sse_cot = (
        "".join(
            f'data: {{"choices":[{{"delta":{{"content":{json.dumps(c)}}}}}]}}\n\n' for c in long_cot_chunks
        )
        + "data: [DONE]\n\n"
    )
    client_cot = httpx.AsyncClient(
        transport=httpx.MockTransport(
            lambda _req: httpx.Response(200, text=sse_cot, headers={"content-type": "text/event-stream"})
        )
    )
    router_cot = LlmRouter(http_client=client_cot, groq_keys=["gsk_1"], openrouter_keys=[])
    deltas_cot = [
        ev["text"]
        async for ev in router_cot.complete_stream([{"role": "user", "content": "D9"}])
        if ev["type"] == "delta"
    ]
    joined_cot = "".join(deltas_cot)
    assert "thinking process" not in joined_cot.lower()
    assert "analyze" not in joined_cot.lower()
    assert joined_cot == "Room D9-306 currently has 4 free USB-C ports and is quiet for study."


def test_get_status_syncs_models_with_ai_config() -> None:
    router = LlmRouter(groq_keys=["gsk_test_1234567890"], openrouter_keys=["sk-or-v1-abcdefghij1234"])
    cfg = AiConfigView(
        primary_provider="openrouter",
        groq_model="llama-3.3-70b-versatile",
        groq_model_fallback="qwen/qwen3-32b",
        openrouter_model="custom/openrouter-primary",
        openrouter_model_fallback="custom/openrouter-fallback",
        rtk_compression_enabled=False,
    )
    status = router.get_status(cfg)
    assert status["primaryProvider"] == "openrouter"
    assert status["rtkCompression"]["enabled"] is False
    assert status["providers"]["groq"]["model"] == "llama-3.3-70b-versatile"
    assert status["providers"]["groq"]["configuredKeys"] == 1
    assert status["providers"]["groq"]["healthyKeys"] == 1
    assert status["providers"]["groq_fallback"]["model"] == "qwen/qwen3-32b"
    assert status["providers"]["openrouter"]["model"] == "custom/openrouter-primary"
    assert status["providers"]["openrouter_fallback"]["model"] == "custom/openrouter-fallback"
    assert len(status["keys"]) == 4
    for key_entry in status["keys"]:
        assert "***" in key_entry["keyMask"]
        assert key_entry["provider"] in status["providers"]


async def test_stream_plaintext_cot_preserves_trailing_whitespace_at_boundary() -> None:
    scenarios = [
        (
            [
                "Here's my thinking process:\n",
                "1. Analyze the request.\n",
                "\n\nRoom D9-306 currently has 4 free ports and ",
                "is quiet for study.",
            ],
            "Room D9-306 currently has 4 free ports and is quiet for study.",
        ),
        (
            [
                "Here's my thinking process:\n1. Analyze\n\n",
                "Room ",
                "D9-306 ",
                "currently ",
                "has ",
                "4 ",
                "free ",
                "outlets ",
                "for ",
                "laptops.",
            ],
            "Room D9-306 currently has 4 free outlets for laptops.",
        ),
        (
            [
                "Here's my thinking process:\n1. Analyze\n\n",
                "The ",
                "study ",
                "room ",
                "D9-306 ",
                "currently ",
                "has ",
                "four ",
                "outlets.",
            ],
            "The study room D9-306 currently has four outlets.",
        ),
    ]
    for chunks, expected in scenarios:
        sse_body = (
            "".join(f'data: {{"choices":[{{"delta":{{"content":{json.dumps(c)}}}}}]}}\n\n' for c in chunks)
            + "data: [DONE]\n\n"
        )
        client = httpx.AsyncClient(
            transport=httpx.MockTransport(
                lambda _req, body=sse_body: httpx.Response(
                    200,
                    text=body,
                    headers={"content-type": "text/event-stream"},
                )
            )
        )
        router = LlmRouter(http_client=client, groq_keys=["gsk_1"], openrouter_keys=[])
        deltas = [
            ev["text"]
            async for ev in router.complete_stream([{"role": "user", "content": "D9-306"}])
            if ev["type"] == "delta"
        ]
        assert "".join(deltas) == expected
        await client.aclose()


class _SlowTrickleStream(httpx.AsyncByteStream):
    """Simulate upstream keepalive/trickle chunks faster than read_timeout but slower than wall-clock."""

    def __init__(self, chunks: list[bytes], delay_per_chunk_s: float, tracker: dict[str, Any]) -> None:
        self._chunks = chunks
        self._delay_s = delay_per_chunk_s
        self._tracker = tracker

    async def __aiter__(self) -> AsyncIterator[bytes]:
        for chunk in self._chunks:
            await asyncio.sleep(self._delay_s)
            yield chunk

    async def aclose(self) -> None:
        self._tracker["closed_count"] = self._tracker.get("closed_count", 0) + 1


async def test_complete_wall_clock_timeout_slow_trickle_fails_over_and_closes_stream() -> None:
    clock = FakeClock()
    calls: list[str] = []
    tracker: dict[str, Any] = {"closed_count": 0}

    async def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        model = body["model"]
        calls.append(model)
        if model == "nvidia/nemotron-3-ultra-550b-a55b:free":
            # 12 chunks x 0.04s = 0.48s total (> 0.12s wall-clock budget), each < read_timeout
            trickle_chunks = [b" " * 8 for _ in range(12)]
            return httpx.Response(
                200,
                stream=_SlowTrickleStream(trickle_chunks, 0.04, tracker),
                headers={"content-type": "application/json"},
            )
        return _make_ok_response("Recovered on fast fallback 120B")

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    router = LlmRouter(
        http_client=client,
        clock=clock,
        groq_keys=[],
        openrouter_keys=["sk-or-1", "sk-or-2"],
        attempt_timeout_later_s=0.12,
        attempt_timeout_final_s=0.50,
        slow_tier_backoff_s=60.0,
    )
    cfg = RouterModelConfig(
        primary_provider="openrouter",
        openrouter_model="nvidia/nemotron-3-ultra-550b-a55b:free",
        openrouter_model_fallback="nvidia/nemotron-3-super-120b-a12b:free",
    )

    res1 = await router.complete([{"role": "user", "content": "Check D9"}], router_config=cfg)
    assert res1 is not None
    assert res1["choices"][0]["message"]["content"] == "Recovered on fast fallback 120B"
    assert res1["_9router"]["status"] == "FAILOVER"
    assert res1["_9router"]["model"] == "nvidia/nemotron-3-super-120b-a12b:free"
    # Slow tier must fail over after 1st timeout without retrying all remaining keys on same slow model
    assert calls == [
        "nvidia/nemotron-3-ultra-550b-a55b:free",
        "nvidia/nemotron-3-super-120b-a12b:free",
    ]
    assert tracker["closed_count"] >= 1

    # Immediate follow-up call skips slow-backed-off 550B tier directly in 0ms
    calls.clear()
    res2 = await router.complete([{"role": "user", "content": "Check TC"}], router_config=cfg)
    assert res2 is not None
    assert calls == ["nvidia/nemotron-3-super-120b-a12b:free"]

    # After 61s backoff expires, primary tier is retried again
    clock.advance(61.0)
    calls.clear()
    res3 = await router.complete([{"role": "user", "content": "Retry 550B"}], router_config=cfg)
    assert res3 is not None
    assert calls[0] == "nvidia/nemotron-3-ultra-550b-a55b:free"
    await client.aclose()


async def test_complete_stream_wall_clock_timeout_slow_trickle_fails_over_and_closes_stream() -> None:
    clock = FakeClock()
    calls: list[str] = []
    tracker: dict[str, Any] = {"closed_count": 0}

    async def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        model = body["model"]
        calls.append(model)
        if model == "nvidia/nemotron-3-ultra-550b-a55b:free":
            keepalive_chunks = [b": OPENROUTER PROCESSING\n\n" for _ in range(12)]
            return httpx.Response(
                200,
                stream=_SlowTrickleStream(keepalive_chunks, 0.04, tracker),
                headers={"content-type": "text/event-stream"},
            )
        sse_ok = (
            'data: {"choices":[{"delta":{"content":"Streamed from fallback 120B"}}]}\n\n'
            'data: {"choices":[],"usage":{"prompt_tokens":15,"completion_tokens":6,"total_tokens":21}}\n\n'
            "data: [DONE]\n\n"
        )
        return httpx.Response(200, text=sse_ok, headers={"content-type": "text/event-stream"})

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    router = LlmRouter(
        http_client=client,
        clock=clock,
        groq_keys=[],
        openrouter_keys=["sk-or-1", "sk-or-2"],
        attempt_timeout_later_s=0.12,
        attempt_timeout_final_s=0.50,
        slow_tier_backoff_s=60.0,
    )
    cfg = RouterModelConfig(
        primary_provider="openrouter",
        openrouter_model="nvidia/nemotron-3-ultra-550b-a55b:free",
        openrouter_model_fallback="nvidia/nemotron-3-super-120b-a12b:free",
    )

    events = [
        ev async for ev in router.complete_stream([{"role": "user", "content": "Hello"}], router_config=cfg)
    ]
    deltas = "".join(ev["text"] for ev in events if ev["type"] == "delta")
    assert deltas == "Streamed from fallback 120B"
    meta = next(ev for ev in events if ev["type"] == "meta")
    assert meta["_9router"]["status"] == "FAILOVER"
    assert meta["_9router"]["model"] == "nvidia/nemotron-3-super-120b-a12b:free"
    assert calls == [
        "nvidia/nemotron-3-ultra-550b-a55b:free",
        "nvidia/nemotron-3-super-120b-a12b:free",
    ]
    assert tracker["closed_count"] >= 1
    await client.aclose()


async def test_slow_backed_off_tier_deferred_as_last_resort_and_retired_404_replacement() -> None:
    clock = FakeClock()
    seen_models: list[str] = []

    def handler_last_resort(request: httpx.Request) -> httpx.Response:
        model = json.loads(request.content.decode("utf-8"))["model"]
        seen_models.append(model)
        if model == "custom/broken-fallback":
            return httpx.Response(404, json={"error": {"message": "Not found"}})
        return _make_ok_response("Recovered from deferred slow tier")

    client1 = httpx.AsyncClient(transport=httpx.MockTransport(handler_last_resort))
    router1 = LlmRouter(
        http_client=client1,
        clock=clock,
        groq_keys=[],
        openrouter_keys=["sk-or-1"],
    )
    router1.providers["openrouter"].mark_slow_timeout(45.0)
    cfg1 = RouterModelConfig(
        primary_provider="openrouter",
        openrouter_model="nvidia/nemotron-3-ultra-550b-a55b:free",
        openrouter_model_fallback="custom/broken-fallback",
    )
    res1 = await router1.complete([{"role": "user", "content": "Hi"}], router_config=cfg1)
    assert res1 is not None
    assert res1["choices"][0]["message"]["content"] == "Recovered from deferred slow tier"
    assert seen_models == [
        "custom/broken-fallback",
        "nvidia/nemotron-3-ultra-550b-a55b:free",
    ]
    await client1.aclose()

    # Retired OpenRouter free model switches cleanly to active replacement even with 1 key
    seen_models.clear()

    def handler_retired(request: httpx.Request) -> httpx.Response:
        model = json.loads(request.content.decode("utf-8"))["model"]
        seen_models.append(model)
        if model == "nvidia/nemotron-3-super-120b-a12b:free":
            return httpx.Response(404, json={"error": {"message": "This model is unavailable for free"}})
        return _make_ok_response("Recovered via active replacement")

    client2 = httpx.AsyncClient(transport=httpx.MockTransport(handler_retired))
    router2 = LlmRouter(
        http_client=client2,
        clock=clock,
        groq_keys=[],
        openrouter_keys=["sk-or-1"],
    )
    cfg2 = RouterModelConfig(
        primary_provider="openrouter",
        openrouter_model="nvidia/nemotron-3-super-120b-a12b:free",
        openrouter_model_fallback="nvidia/nemotron-3-ultra-550b-a55b:free",
    )
    res2 = await router2.complete([{"role": "user", "content": "Hi"}], router_config=cfg2)
    assert res2 is not None
    assert res2["choices"][0]["message"]["content"] == "Recovered via active replacement"
    assert seen_models == [
        "nvidia/nemotron-3-super-120b-a12b:free",
        "nvidia/nemotron-3.5-lightning:free",
    ]
    await client2.aclose()


async def test_no_duplicate_key_hammering_and_emergency_free_model_fallback() -> None:
    clock = FakeClock()
    seen_calls: list[tuple[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        auth = request.headers["Authorization"]
        model = json.loads(request.content.decode("utf-8"))["model"]
        seen_calls.append((auth, model))
        if model == "google/gemma-4-26b-a4b-it:free":
            return _make_ok_response("Recovered via Gemma 4 emergency free tier")
        return httpx.Response(429, text="Rate limit exceeded")

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    router = LlmRouter(
        http_client=client,
        clock=clock,
        groq_keys=["gsk_1", "gsk_2"],
        openrouter_keys=["sk-or-1", "sk-or-2"],
        rate_limit_retry_wait_s=0.0,
    )
    res = await router.complete([{"role": "user", "content": "Check D9"}])
    assert res is not None
    assert res["choices"][0]["message"]["content"] == "Recovered via Gemma 4 emergency free tier"
    # Each key in each tier must be tried at most once (no hammering Key #1 7 times)
    groq_auths = [auth for auth, m in seen_calls if m == "openai/gpt-oss-120b"]
    assert groq_auths == ["Bearer gsk_1", "Bearer gsk_2"]
    assert seen_calls[-1][1] == "google/gemma-4-26b-a4b-it:free"
    await client.aclose()


async def test_rate_limit_recovery_picks_soonest_cooldown_provider() -> None:
    attempt = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal attempt
        attempt += 1
        model = json.loads(request.content.decode("utf-8"))["model"]
        # First pass rate-limits everything with Retry-After=1 on emergency tier, 60 on primary
        if model == "openai/gpt-oss-20b" and attempt > 4:
            return _make_ok_response("Recovered after waiting for soonest emergency cooldown")
        if model == "openai/gpt-oss-20b":
            return httpx.Response(429, headers={"Retry-After": "1"}, text="RPM limit")
        return httpx.Response(429, headers={"Retry-After": "60"}, text="TPM limit")

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    router = LlmRouter(
        http_client=client,
        groq_keys=["gsk_1"],
        openrouter_keys=["sk-or-1"],
        rate_limit_retry_wait_s=0.5,
    )
    res = await router.complete(
        [{"role": "user", "content": "Check TQB-T4"}],
        total_timeout_s=10.0,
    )
    assert res is not None
    assert res["choices"][0]["message"]["content"] == "Recovered after waiting for soonest emergency cooldown"
    assert res["_9router"]["model"] == "openai/gpt-oss-20b"
    await client.aclose()


async def test_orcarouter_3_provider_failover_402_and_free_access_denied_cooldown() -> None:
    clock = FakeClock()
    seen_calls: list[tuple[str, str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        auth = request.headers["Authorization"]
        model = json.loads(request.content.decode("utf-8"))["model"]
        url = str(request.url)
        seen_calls.append((url, auth, model))
        if auth == "Bearer orca-denied":
            return httpx.Response(
                429,
                headers={"X-Should-Retry": "false"},
                json={
                    "error": {
                        "code": "free_rate_limited",
                        "metadata": {"reason": "err_free_access_denied", "retryable": False},
                    }
                },
            )
        if model == "deepseek/deepseek-v4-flash-free":
            return httpx.Response(402, json={"error": {"code": "free_quota_exhausted"}})
        if model == "tencent/hy4-preview-free":
            return _make_ok_response("Phòng D9-306 còn 4 ổ cắm trống.")
        return httpx.Response(429, text="Rate limit")

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    router = LlmRouter(
        http_client=client,
        clock=clock,
        groq_keys=["gsk-1"],
        orcarouter_keys=["orca-denied", "orca-ok"],
        openrouter_keys=["or-1"],
        rate_limit_retry_wait_s=0.0,
    )

    # Default groq primary fails over to orcarouter (before openrouter)
    res1 = await router.complete([{"role": "user", "content": "Check D9-306"}])
    assert res1 is not None
    assert res1["_9router"]["provider"] == "orcarouter"
    assert res1["_9router"]["tier_name"] == "orcarouter_fallback"
    assert res1["_9router"]["model"] == "tencent/hy4-preview-free"

    # orca-denied key must receive long 3600s cooldown (with jitter >= 2800s)
    status = router.get_status(AiConfigView())
    assert "orcarouter" in status["providers"]
    assert "orcarouter_fallback" in status["providers"]
    denied_keys = [k for k in status["keys"] if k["provider"] == "orcarouter" and k["keyId"] == 1]
    assert len(denied_keys) == 1
    assert denied_keys[0]["cooldownRemainingSec"] >= 2800.0

    # OrcaRouter primary ordering puts orcarouter -> orcarouter_fallback first
    seen_calls.clear()
    orca_cfg = RouterModelConfig(
        primary_provider="orcarouter",
        orcarouter_model="orcarouter/custom-402",
        orcarouter_model_fallback="tencent/hy4-preview-free",
    )
    res2 = await router.complete([{"role": "user", "content": "Check TC"}], router_config=orca_cfg)
    assert res2 is not None
    assert seen_calls[0][1] == "Bearer orca-ok"
    assert res2["_9router"]["model"] == "tencent/hy4-preview-free"
    await client.aclose()


async def test_orcarouter_stream_402_failover_and_separates_reasoning_content() -> None:
    clock = FakeClock()

    def handler(request: httpx.Request) -> httpx.Response:
        model = json.loads(request.content.decode("utf-8"))["model"]
        if model == "deepseek/deepseek-v4-flash-free":
            return httpx.Response(402, json={"error": {"code": "free_quota_exhausted"}})
        sse_ok = (
            'data: {"choices":[{"delta":{"reasoning_content":"Internal step 1"}}]}\n\n'
            'data: {"choices":[{"delta":{"content":"Quầy D9-T1 còn 6 pin 100W."}}]}\n\n'
            'data: {"choices":[],"usage":{"prompt_tokens":20,"completion_tokens":10,"total_tokens":30}}\n\n'
            "data: [DONE]\n\n"
        )
        return httpx.Response(200, text=sse_ok, headers={"content-type": "text/event-stream"})

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    router = LlmRouter(
        http_client=client,
        clock=clock,
        groq_keys=[],
        orcarouter_keys=["orca-ok"],
        openrouter_keys=[],
    )
    orca_cfg = RouterModelConfig(primary_provider="orcarouter")
    events = [
        ev
        async for ev in router.complete_stream(
            [{"role": "user", "content": "Check D9-T1"}],
            router_config=orca_cfg,
        )
    ]
    deltas = "".join(ev["text"] for ev in events if ev["type"] == "delta")
    assert deltas == "Quầy D9-T1 còn 6 pin 100W."
    assert "Internal step 1" not in deltas
    meta = next(ev for ev in events if ev["type"] == "meta")
    assert meta["_9router"]["provider"] == "orcarouter"
    assert meta["_9router"]["model"] == "tencent/hy4-preview-free"
    await client.aclose()


async def test_5xx_fast_failover_cooldown_and_200_error_choices_guard(caplog) -> None:
    clock = FakeClock()
    seen_models: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        model = body["model"]
        seen_models.append(model)
        if model == "openai/gpt-oss-120b":
            return httpx.Response(
                503,
                text="upstream bad gateway with leaked Bearer secret-tok-1234 and gsk_secretkey1234",
            )
        if model == "qwen/qwen3.8-27b":
            # HTTP 200 carrying an error payload instead of choices must fail over without crashing.
            return httpx.Response(200, json={"error": {"message": "sk-or-secret999 backend fault"}})
        if body.get("stream"):
            sse = (
                'data: {"choices":[{"delta":{"content":"Stream recovered"}}]}\n\n'
                'data: {"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":5}}\n\n'
                "data: [DONE]\n\n"
            )
            return httpx.Response(200, text=sse, headers={"content-type": "text/event-stream"})
        return _make_ok_response("Recovered from 5xx and 200-error")

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    router = LlmRouter(
        http_client=client,
        clock=clock,
        groq_keys=["gsk_1", "gsk_2", "gsk_3", "gsk_4", "gsk_5"],
        openrouter_keys=["sk-or-1"],
        slow_tier_backoff_s=45.0,
    )
    caplog.set_level("WARNING", logger="app.core.llm_router")
    res = await router.complete([{"role": "user", "content": "Check D9"}])
    assert res is not None
    assert res["choices"][0]["message"]["content"] == "Recovered from 5xx and 200-error"
    # Must NOT hammer all 5 keys on 503 tier — caps at 2 attempts then marks slow backoff & fails over.
    assert seen_models.count("openai/gpt-oss-120b") == 2
    assert router.providers["groq"].is_slow_backed_off() is True
    assert router.providers["groq"].active_key_count() == 3

    # Secrets in error body must be scrubbed in warning logs.
    logged_text = "\n".join(r.getMessage() for r in caplog.records)
    assert "gsk_secretkey1234" not in logged_text
    assert "secret-tok-1234" not in logged_text
    assert "sk-or-secret999" not in logged_text

    # Streaming also fast-fails over on 502 without hammering all keys.
    seen_models.clear()

    def stream_handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        model = body["model"]
        seen_models.append(model)
        if model == "qwen/qwen3.8-27b":
            return httpx.Response(502, text="Bad gateway")
        if model == "openai/gpt-oss-120b":
            return httpx.Response(503, text="Service unavailable")
        sse = (
            'data: {"choices":[{"delta":{"content":"Stream recovered"}}]}\n\n'
            'data: {"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":5}}\n\n'
            "data: [DONE]\n\n"
        )
        return httpx.Response(200, text=sse, headers={"content-type": "text/event-stream"})

    router._http_client_override = httpx.AsyncClient(transport=httpx.MockTransport(stream_handler))
    events = [ev async for ev in router.complete_stream([{"role": "user", "content": "Check D9"}])]
    assert "".join(ev["text"] for ev in events if ev["type"] == "delta") == "Stream recovered"
    assert seen_models.count("qwen/qwen3.8-27b") <= 2
    await router._http_client_override.aclose()
    await client.aclose()


async def test_shared_http_client_disables_redirects() -> None:
    from app.core.http_client import HttpClientManager

    mgr = HttpClientManager()
    client = mgr.get_client()
    try:
        assert client.follow_redirects is False
    finally:
        await mgr.close()
