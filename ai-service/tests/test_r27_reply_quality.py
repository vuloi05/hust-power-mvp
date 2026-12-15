"""Round 27 T5 reproduction and reply-quality regression tests (100% fake providers, zero live LLM calls)."""

import json
from typing import Any

import httpx

from app.agent.orchestrator import (
    _TOOL_LABELS,
    AiOrchestrator,
    StreamingDeltaSanitizer,
    sanitize_assistant_reply,
)
from app.agent.prompts import build_system_prompt
from app.agent.tools import TOOL_DEFINITIONS
from app.core.llm_router import LlmRouter
from app.core.security import AiPrincipal
from app.services.config_service import AiConfigView
from tests.test_agent_and_routes import StubBackendClient, StubConfigService, StubConversationService


class ScenarioLendingBackendClient(StubBackendClient):
    def __init__(self, *, active_hold: dict[str, Any] | None, active_loan: dict[str, Any] | None) -> None:
        self._active_hold = active_hold
        self._active_loan = active_loan

    async def get_my_lending_status(self, raw_token: str, language: str = "vi") -> dict[str, Any]:
        return {
            "activeHold": self._active_hold,
            "activeLoan": self._active_loan,
            "history": [],
        }

    async def get_my_active_desk(self, raw_token: str, language: str = "vi") -> dict[str, Any] | None:
        return None


def _legacy_google_student(*, display_name: str | None = "Nguyễn Minh Anh") -> AiPrincipal:
    return AiPrincipal(
        user_id=99,
        username="G_9a4793bd90",
        role="ROLE_STUDENT",
        student_code="20235768",
        display_name=display_name,
        must_set_password=False,
        token_version=1,
        raw_token="fake-student-jwt",
        auth_source="bearer",
    )


def _parse_sse_events(raw_body: str) -> list[tuple[str, dict[str, Any]]]:
    events: list[tuple[str, dict[str, Any]]] = []
    for block in raw_body.strip().split("\n\n"):
        if not block.strip():
            continue
        ev_name = "message"
        data_line = ""
        for line in block.splitlines():
            if line.startswith("event:"):
                ev_name = line[6:].strip()
            elif line.startswith("data:"):
                data_line = line[5:].strip()
        if data_line:
            events.append((ev_name, json.loads(data_line)))
    return events


def test_t5_system_prompt_uses_display_name_and_forbids_tool_narration() -> None:
    principal = _legacy_google_student(display_name="Nguyễn Minh Anh")
    prompt = build_system_prompt(
        principal=principal,
        language="vi",
        student_auto_tools_enabled=True,
    )

    assert "Nguyễn Minh Anh" in prompt
    assert "G_9a4793bd90" not in prompt
    lowered = prompt.lower()
    assert "never mention internal tool" in lowered
    assert "never narrate" in lowered
    assert "gọi công cụ thích hợp" not in lowered or "never narrate" in lowered
    assert "from the tools above" not in lowered

    # When display_name is absent or itself a legacy G_ ID, prompt must omit personal greeting name.
    for empty_name in (None, "", "   ", "G_9a4793bd90", "99"):
        no_name_principal = _legacy_google_student(display_name=empty_name)
        no_name_prompt = build_system_prompt(
            principal=no_name_principal,
            language="vi",
            student_auto_tools_enabled=True,
        )
        assert "G_9a4793bd90" not in no_name_prompt
        assert "displayName=" not in no_name_prompt
        assert "omit any personal name" in no_name_prompt.lower()


def test_t5_tool_labels_cover_all_tools_without_raw_fallback() -> None:
    missing = set(TOOL_DEFINITIONS.keys()) - set(_TOOL_LABELS.keys())
    assert missing == set(), f"Missing localized labels for tools: {sorted(missing)}"

    for lang in ("vi", "en", "ja"):
        for tool_name in TOOL_DEFINITIONS:
            label = AiOrchestrator._tool_status_label(tool_name, lang)
            assert label
            assert tool_name not in label
            assert not label.startswith("Running ")

        fallback_label = AiOrchestrator._tool_status_label("unknown_internal_tool", lang)
        assert "unknown_internal_tool" not in fallback_label
        assert "Running " not in fallback_label


def test_t5_sanitizer_and_sliding_window_delta_buffer_block_mid_stream_leaks() -> None:
    # 1. Final reply sanitizer strips tool names, narration sentences, G_ IDs, and pseudo-tool blocks
    dirty = (
        "Chào G_9a4793bd90, hiện tại bạn chưa giữ chỗ hay mượn pin nào. "
        "Khi nhận được yêu cầu cụ thể, mình sẽ gọi công cụ thích hợp như "
        "get_my_lending_status hoặc list_counters. "
        "Mình có thể kiểm tra quầy còn pin qua list_counters nếu bạn muốn. "
        '<tool_call><function=get_my_lending_status></function></tool_call>'
    )
    cleaned = sanitize_assistant_reply(dirty)
    assert "G_9a4793bd90" not in cleaned
    assert "get_my_lending_status" not in cleaned
    assert "list_counters" not in cleaned
    assert "gọi công cụ" not in cleaned.lower()
    assert "<tool_call" not in cleaned
    assert "hiện tại bạn chưa giữ chỗ hay mượn pin nào." in cleaned
    assert "Mình có thể kiểm tra quầy còn pin nếu bạn muốn." in cleaned

    # 2. Sliding-window lookahead buffer prevents split tool names/tags from flashing in delta chunks
    sanitizer = StreamingDeltaSanitizer(strip_cot_fn=LlmRouter.strip_thinking_and_cot)
    chunks = [
        "<subconscious_stream>Need to check lending</subconscious_stream>",
        "Xin chào Nguyễn Minh Anh, ",
        "bạn chưa giữ pin nào. ",
        "Khi nhận được yêu cầu cụ thể, mình sẽ gọi công",
        " cụ thích hợp như get_my_lend",
        "ing_status hoặc list_cou",
        "nters. ",
        "Bạn có muốn kiểm tra quầy D9-T1 không?",
    ]
    emitted: list[str] = []
    for ch in chunks:
        out = sanitizer.feed(ch)
        if out:
            emitted.append(out)
            for forbidden in ("subconscious_stream", "get_my_", "list_cou", "công cụ", "gọi công"):
                assert forbidden not in out.lower(), f"Mid-stream delta leaked {forbidden!r}: {out!r}"
    tail = sanitizer.flush()
    if tail:
        emitted.append(tail)

    assembled = "".join(emitted)
    assert "Xin chào Nguyễn Minh Anh, bạn chưa giữ pin nào." in assembled
    assert "Bạn có muốn kiểm tra quầy D9-T1 không?" in assembled
    for forbidden in ("get_my_lending_status", "list_counters", "gọi công cụ", "subconscious_stream"):
        assert forbidden not in assembled.lower()


async def test_t5_screenshot_repro_status_query_direct_reply_no_tool_leaks(monkeypatch) -> None:
    """Reproduce screenshot transcript across neither / hold / loan / both states."""
    principal = _legacy_google_student(display_name="Nguyễn Minh Anh")

    def make_fake_llm(state_desc: str):
        def fake_llm_handler(request: httpx.Request) -> httpx.Response:
            payload = json.loads(request.content.decode("utf-8"))
            msgs = payload.get("messages") or []
            has_tool_result = any(m.get("role") == "tool" for m in msgs)

            if payload.get("stream"):
                chunks = [
                    f"Chào Nguyễn Minh Anh, {state_desc}. ",
                    "Khi nhận được yêu cầu cụ thể, mình sẽ gọi công cụ thích hợp như ",
                    "get_my_lending_status hoặc list_counters nếu cần.",
                ]
                sse_lines = "".join(
                    f'data: {json.dumps({"choices": [{"delta": {"content": c}}]}, ensure_ascii=False)}\n\n'
                    for c in chunks
                )
                sse_lines += (
                    'data: {"choices":[],"usage":'
                    '{"prompt_tokens":20,"completion_tokens":15,"total_tokens":35}}\n\n'
                    "data: [DONE]\n\n"
                )
                return httpx.Response(200, text=sse_lines, headers={"content-type": "text/event-stream"})

            if not has_tool_result:
                return httpx.Response(
                    200,
                    json={
                        "choices": [
                            {
                                "index": 0,
                                "message": {
                                    "role": "assistant",
                                    "content": (
                                        "Chào G_9a4793bd90, hiện tại bạn chưa giữ chỗ hay mượn pin nào. "
                                        "Khi nhận được yêu cầu cụ thể, mình sẽ gọi công cụ thích hợp "
                                        "như get_my_lending_status hoặc list_counters."
                                    ),
                                },
                                "finish_reason": "stop",
                            }
                        ],
                        "usage": {"prompt_tokens": 15, "completion_tokens": 20, "total_tokens": 35},
                    },
                )

            return httpx.Response(
                200,
                json={
                    "choices": [
                        {
                            "index": 0,
                            "message": {
                                "role": "assistant",
                                "content": (
                                    f"Chào Nguyễn Minh Anh, {state_desc}. "
                                    "Mình có thể kiểm tra quầy còn pin qua list_counters nếu bạn muốn."
                                ),
                            },
                            "finish_reason": "stop",
                        }
                    ],
                    "usage": {"prompt_tokens": 25, "completion_tokens": 20, "total_tokens": 45},
                },
            )

        return fake_llm_handler

    sample_hold = {
        "holdId": 77,
        "pickupCode": "PL-7777",
        "counterCode": "D9-T1",
        "status": "HELD",
        "needExtensionCord": False,
        "requestedLoanMinutes": 120,
        "heldAt": "2026-12-10T10:00:00Z",
        "expiresAt": "2026-12-10T10:05:00Z",
        "qrPayload": "powerlink://hold/PL-7777/20235768",
    }
    sample_loan = {
        "loanId": 88,
        "counterCode": "TQB-T3",
        "batterySerial": "PL-BAT-088",
        "batteryChargePercent": 96,
        "hasExtensionCord": True,
        "status": "ACTIVE",
        "checkedOutAt": "2026-12-10T09:00:00Z",
        "dueAt": "2026-12-10T11:00:00Z",
        "extensionCount": 0,
        "maxExtensions": 2,
    }

    cases = [
        (None, None, "bạn hiện chưa có lượt giữ chỗ hay mượn pin 100W nào", []),
        (sample_hold, None, "bạn đang giữ chỗ mã PL-7777 tại quầy D9-T1", ["HOLD_QR"]),
        (None, sample_loan, "bạn đang mượn pin từ quầy TQB-T3", ["LOAN_TIMER"]),
        (
            sample_hold,
            sample_loan,
            "bạn đang giữ chỗ PL-7777 và có lượt mượn pin tại TQB-T3",
            ["HOLD_QR", "LOAN_TIMER"],
        ),
    ]

    async def fake_usage(**_kwargs: Any) -> None:
        return None

    monkeypatch.setattr("app.agent.orchestrator.record_usage_log", fake_usage)

    for active_hold, active_loan, desc, expected_card_types in cases:
        mock_http = httpx.AsyncClient(transport=httpx.MockTransport(make_fake_llm(desc)))
        router = LlmRouter(http_client=mock_http, groq_keys=["gsk_test"], openrouter_keys=[])
        orch = AiOrchestrator(
            llm_router=router,
            config_svc=StubConfigService(AiConfigView(student_auto_tools_enabled=True)),
            conv_svc=StubConversationService(),
            bc=ScenarioLendingBackendClient(active_hold=active_hold, active_loan=active_loan),
        )
        try:
            res = await orch.run_chat(
                principal=principal,
                message="Tôi đang giữ chỗ hay mượn pin nào không?",
                conversation_id=None,
                language="vi",
            )
            assert "get_my_lending_status" in res["toolsUsed"]
            assert [c["type"] for c in res["cards"]] == expected_card_types
            for leaked in ("G_9a4793bd90", "get_my_lending_status", "list_counters", "gọi công cụ"):
                assert leaked.lower() not in res["reply"].lower()
            assert desc in res["reply"]

            sse_raw = "".join(
                [
                    chunk
                    async for chunk in orch.run_chat_stream(
                        principal=principal,
                        message="Tôi đang giữ chỗ hay mượn pin nào không?",
                        conversation_id=None,
                        language="vi",
                    )
                ]
            )
            events = _parse_sse_events(sse_raw)
            delta_text = "".join(data["text"] for name, data in events if name == "delta")
            done_payload = next(data for name, data in events if name == "done")

            assert "get_my_lending_status" in done_payload["toolsUsed"]
            assert [c["type"] for c in done_payload["cards"]] == expected_card_types
            for leaked in ("G_9a4793bd90", "get_my_lending_status", "list_counters", "gọi công cụ"):
                assert leaked.lower() not in delta_text.lower()
                assert leaked.lower() not in done_payload["reply"].lower()
        finally:
            await mock_http.aclose()


def test_t5_empty_lending_fallback_synthesizes_clean_reply() -> None:
    for lang, expected_phrase in (
        ("vi", "chưa có lượt giữ chỗ"),
        ("en", "no active 5-minute battery hold"),
        ("ja", "有効な5分間取り置き"),
    ):
        reply = AiOrchestrator._fallback_from_tool_outputs(
            [("get_my_lending_status", {"activeHold": None, "activeLoan": None, "history": []})],
            lang,
            "Tôi đang giữ chỗ hay mượn pin nào không?",
        )
        assert reply is not None
        assert expected_phrase in reply.lower()
        assert "get_my_lending_status" not in reply
