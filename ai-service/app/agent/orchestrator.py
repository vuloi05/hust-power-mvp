"""HustPower AI ReAct Orchestrator with Kahneman gating, Gorilla RAT, and SSE streaming."""

import asyncio
import json
import logging
import re
import time
import unicodedata
from collections.abc import AsyncIterator, Callable
from typing import Any

from app.agent.cards import build_cards_from_tool_outputs
from app.agent.prompts import build_system_prompt
from app.agent.tools import (
    ALL_MUTATION_TOOLS,
    TOOL_DEFINITIONS,
    ToolOutcome,
    execute_tool_call,
    is_safe_ai_link,
    resolve_scoped_tools,
)
from app.core.errors import ApiProblemError, build_problem_detail, localized_error_text
from app.core.llm_router import LlmRouter
from app.core.security import AiPrincipal
from app.services.backend_client import BackendClient, backend_client
from app.services.config_service import AiConfigView, ConfigService, config_service
from app.services.conversation_service import (
    ConversationService,
    build_pending_action_record,
    conversation_service,
    public_pending_action_view,
    resolve_conversation_uuid,
)
from app.services.usage_service import record_usage_log

logger = logging.getLogger("app.agent.orchestrator")

_SIMPLE_QUERY_RE = re.compile(
    r"^(?:ca hoc|current shift|gio|may gio|bao nhieu|how many|con pin|con cho|con o|"
    r"status|trang thai|quay [a-z0-9-]+|phong [a-z0-9-]+)",
    re.IGNORECASE,
)
_EMOJI_RANGE_RE = re.compile(
    "[\U0001f300-\U0001f9ff\U0001fa00-\U0001faff\u2600-\u27bf\ufe0f]+",
    flags=re.UNICODE,
)
_TYPO_HYPHEN_BETWEEN_ALNUM_RE = re.compile(r"(?<=[A-Za-z0-9])[\u2013\u2212](?=[A-Za-z0-9])")
_STUDENT_ACTION_INTENT_RE = re.compile(
    r"(giu pin|giu cho|dat truoc|create_hold|huy giu|huy hold|cancel hold|"
    r"roi cho|roi ban|leave desk|leave_desk|gia han|extend loan|extend_loan|"
    r"check.?in|dat cho|ngoi ban|bao hong|report.*issue)",
    re.IGNORECASE,
)
_READ_LENDING_STATUS_QUERY_RE = re.compile(
    r"(?:"
    r"(?:toi|minh|em|ban|my|do i|am i)\s+(?:co\s+)?(?:dang\s+)?(?:giu cho|giu pin|muon pin|hold|loan)"
    r"|(?:giu cho|giu pin|muon pin|active hold|active loan|lending status|trang thai giu|trang thai muon)"
    r".*(?:nao khong|khong|\?|status|kiem tra|check)"
    r"|(?:予約|貸出).*(?:確認|状況|あり)"
    r")",
    re.IGNORECASE,
)
_EXPLICIT_MUTATION_HOLD_VERB_RE = re.compile(
    r"(?:dat giu|giu giup|giu ho|giu cho toi|giu cho minh|tao giu|muon giu|hold a|reserve a|create_hold)",
    re.IGNORECASE,
)
_READ_DESK_STATUS_QUERY_RE = re.compile(
    r"(?:(?:toi|minh|em|my|am i)\s+(?:co\s+)?(?:dang ngoi|dang check-?in)|ban nao|cho ngoi cua toi|"
    r"active desk|checked in|利用中の座席)",
    re.IGNORECASE,
)
_READ_COUNTER_STOCK_QUERY_RE = re.compile(
    r"(?:(?:quay|counter).*(?:con pin|bao nhieu pin|con bao nhieu|stock|available)|"
    r"(?:con pin|bao nhieu pin|ton kho).*(?:khong|\?|quay|nao|dau))",
    re.IGNORECASE,
)
_ACTION_REFUSAL_HINT_RE = re.compile(
    r"(het pin|het cho|0/10|khong con pin|out of stock|no battery|"
    r"center_no_outlet|no_outlet|khong co o cam|khong o cam|no outlet|no_free_ports|"
    r"chua giu|khong co hold|khong co luot giu|chua muon|khong co khoan muon|"
    r"khong ngoi|chua check-in|toi da|maximum|vuot qua|"
    r"da giu|dang giu|da muon|dang muon|dang ngoi|already checked|already holding|already has)",
    re.IGNORECASE,
)
_EXPLICIT_COUNTER_CODE_RE = re.compile(
    r"\b([A-Za-z]{1,4}\d?-T\d+)\b",
    re.IGNORECASE,
)
_COUNTER_SWITCH_OR_OOS_RE = re.compile(
    r"(het pin|het cho|khong con pin|0/10|out of stock|no battery|"
    r"quay khac|gan nhat|nearest|thay the|alternative|chuyen sang|doi sang|switch to)",
    re.IGNORECASE,
)
_MAX_TOOL_CALLS_PER_STEP = 6
_STREAM_LEAK_GUARD_BYTES = 512
_FALSE_ACTION_OR_QUESTION_RE = re.compile(
    r"(\?|da chuan bi|xac nhan tren the|the xac nhan|confirmation card|"
    r"cap mo rong|extension cord|can ho tro gi|chao ban)",
    re.IGNORECASE,
)
_MUTATION_NUDGE_PROMPT = (
    "You did NOT call any mutation tool, so pendingAction is empty. "
    "Do NOT ask confirmation or optional-argument questions in prose and do NOT "
    "claim a confirmation card was prepared unless you actually invoke the tool. "
    "If the requested counter/desk/hold/loan is eligible and available, call the "
    "appropriate mutation tool now (set needExtensionCord=true if user asked for "
    "day noi dai/day keo dai/extension cord, otherwise false)."
)
_WANTS_EXTENSION_CORD_RE = re.compile(
    r"(day noi|day keo|extension cord|extension cable|cap mo rong|kem day|them day|"
    r"co day noi|co day keo|co kem day|\bcord\b|\bcable\b)",
    re.IGNORECASE,
)
_NO_EXTENSION_CORD_RE = re.compile(
    r"(?:\b(?:khong|ko|k|chua)\s+(?:(?:can|lay|muon|them|kem|su dung|dung|co)\s+)?"
    r"(?:day|cap|extension|cord|cable)\b"
    r"|\b(?:no|without|don'?t\s+need|do\s+not\s+need|skip)\s+(?:an?\s+)?"
    r"(?:extension\s+)?(?:cord|cable)\b)",
    re.IGNORECASE,
)


def _fold_vi(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text.replace("đ", "d").replace("Đ", "D"))
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch)).lower()


def normalize_typography(text: str) -> str:
    # Normalize LLM typographic dashes/non-breaking spaces to ASCII so codes like D9-T1 match cleanly.
    normalized = (
        text.replace("\u2010", "-")
        .replace("\u2011", "-")
        .replace("\u2012", "-")
        .replace("\u202f", " ")
        .replace("\u00a0", " ")
    )
    return _TYPO_HYPHEN_BETWEEN_ALNUM_RE.sub("-", normalized)


def _should_nudge_missing_mutation_tool(
    *,
    principal: AiPrincipal,
    config: AiConfigView,
    message: str,
    raw_content: str,
    scoped_tools: list[dict[str, Any]],
    tools_used: list[str],
    pending_actions: list[dict[str, Any]],
    already_nudged: bool,
) -> bool:
    if (
        already_nudged
        or principal.role != "ROLE_STUDENT"
        or not config.student_auto_tools_enabled
        or principal.must_set_password
        or pending_actions
        or any(t in ALL_MUTATION_TOOLS for t in tools_used)
    ):
        return False
    has_scoped_mutation = any(
        (t.get("function") or {}).get("name") in ALL_MUTATION_TOOLS for t in scoped_tools
    )
    if not has_scoped_mutation:
        return False
    if not _STUDENT_ACTION_INTENT_RE.search(folded_msg := _fold_vi(message)):
        return False
    if _READ_LENDING_STATUS_QUERY_RE.search(folded_msg) and not _EXPLICIT_MUTATION_HOLD_VERB_RE.search(
        folded_msg
    ):
        return False
    reply_folded = _fold_vi(raw_content)
    if _FALSE_ACTION_OR_QUESTION_RE.search(reply_folded):
        return True
    if not _ACTION_REFUSAL_HINT_RE.search(reply_folded):
        return True
    return False


def _should_nudge_missing_read_tool(
    *,
    principal: AiPrincipal,
    message: str,
    scoped_tools: list[dict[str, Any]],
    tools_used: list[str],
    already_nudged: bool,
) -> list[str]:
    """Identify mandatory live status read tools omitted by the model on status queries."""
    if already_nudged or not principal.is_authenticated:
        return []
    scoped_names = {
        str((t.get("function") or {}).get("name") or "")
        for t in scoped_tools
        if isinstance(t, dict)
    }
    folded = _fold_vi(message)
    missing: list[str] = []

    if (
        principal.role == "ROLE_STUDENT"
        and "get_my_lending_status" in scoped_names
        and "get_my_lending_status" not in tools_used
        and _READ_LENDING_STATUS_QUERY_RE.search(folded)
        and not _EXPLICIT_MUTATION_HOLD_VERB_RE.search(folded)
    ):
        missing.append("get_my_lending_status")

    if (
        principal.role == "ROLE_STUDENT"
        and "get_my_active_desk" in scoped_names
        and "get_my_active_desk" not in tools_used
        and _READ_DESK_STATUS_QUERY_RE.search(folded)
    ):
        missing.append("get_my_active_desk")

    if (
        "list_counters" in scoped_names
        and "list_counters" not in tools_used
        and _READ_COUNTER_STOCK_QUERY_RE.search(folded)
        and not _EXPLICIT_MUTATION_HOLD_VERB_RE.search(folded)
    ):
        missing.append("list_counters")

    return missing


_TOOL_LABELS: dict[str, dict[str, str]] = {
    "get_current_shift": {
        "vi": "Đang kiểm tra ca học hiện tại",
        "en": "Checking current class shift",
        "ja": "現在の時限を確認中",
    },
    "list_buildings": {
        "vi": "Đang lấy danh sách tòa nhà HUST",
        "en": "Listing HUST buildings",
        "ja": "キャンパス建物を取得中",
    },
    "search_rooms": {
        "vi": "Đang tìm phòng còn ổ cắm trống",
        "en": "Searching rooms with free outlets",
        "ja": "空きコンセントのある部屋を検索中",
    },
    "get_floor_map": {
        "vi": "Đang kiểm tra mặt bằng tầng",
        "en": "Inspecting building floor layout",
        "ja": "フロア配置を確認中",
    },
    "get_room_map": {
        "vi": "Đang kiểm tra sơ đồ bàn và ổ cắm phòng",
        "en": "Inspecting room desk & outlet map",
        "ja": "部屋の座席・コンセント配置を確認中",
    },
    "list_counters": {
        "vi": "Đang kiểm tra tồn kho pin 100W tại các quầy",
        "en": "Checking 100W battery counter stock",
        "ja": "100Wバッテリー在庫を確認中",
    },
    "get_my_active_desk": {
        "vi": "Đang kiểm tra bàn bạn đang ngồi",
        "en": "Checking your active desk session",
        "ja": "利用中の座席を確認中",
    },
    "get_my_lending_status": {
        "vi": "Đang kiểm tra trạng thái giữ chỗ và mượn pin",
        "en": "Checking your hold and battery loan status",
        "ja": "予約・貸出状況を確認中",
    },
    "create_hold_5m": {
        "vi": "Đang xử lý giữ chỗ pin 100W (5 phút)",
        "en": "Preparing 5-minute 100W battery hold",
        "ja": "5分間バッテリー予約を処理中",
    },
    "check_in_desk": {
        "vi": "Đang xử lý check-in bàn học",
        "en": "Processing desk check-in",
        "ja": "座席チェックインを処理中",
    },
    "extend_loan": {
        "vi": "Đang xử lý gia hạn lượt mượn pin",
        "en": "Processing battery loan extension",
        "ja": "貸出延長を処理中",
    },
    "cancel_hold": {
        "vi": "Đang chuẩn bị xác nhận hủy giữ chỗ",
        "en": "Preparing hold cancellation confirmation",
        "ja": "予約キャンセル確認を準備中",
    },
    "leave_desk": {
        "vi": "Đang chuẩn bị xác nhận rời chỗ",
        "en": "Preparing leave-desk confirmation",
        "ja": "退席確認を準備中",
    },
    "report_desk_issue": {
        "vi": "Đang chuẩn bị báo cáo tình trạng bàn",
        "en": "Preparing desk issue report",
        "ja": "座席不具合報告を準備中",
    },
    "list_counter_loans": {
        "vi": "Đang tải danh sách lượt mượn tại quầy",
        "en": "Loading counter loan records",
        "ja": "カウンター貸出一覧を取得中",
    },
    "list_counter_holds": {
        "vi": "Đang tải danh sách lượt giữ pin tại quầy",
        "en": "Loading counter pending holds",
        "ja": "カウンター予約一覧を取得中",
    },
    "lookup_student_lending": {
        "vi": "Đang tra cứu hồ sơ giữ pin/mượn pin sinh viên",
        "en": "Looking up student hold & loan records",
        "ja": "学生の予約・貸出履歴を照会中",
    },
    "staff_checkout": {
        "vi": "Đang chuẩn bị giao pin 100W cho sinh viên",
        "en": "Preparing battery checkout at counter",
        "ja": "貸出処理を準備中",
    },
    "staff_return": {
        "vi": "Đang chuẩn bị thu hồi pin 100W tại quầy",
        "en": "Preparing battery return at counter",
        "ja": "返却処理を準備中",
    },
    "staff_swap": {
        "vi": "Đang chuẩn bị đổi pin dự phòng tại quầy",
        "en": "Preparing battery swap at counter",
        "ja": "バッテリー交換処理を準備中",
    },
    "staff_restock": {
        "vi": "Đang chuẩn bị bổ sung tồn kho tại quầy",
        "en": "Preparing counter inventory restock",
        "ja": "在庫補充処理を準備中",
    },
    "get_admin_overview": {
        "vi": "Đang tổng hợp số liệu toàn hệ thống",
        "en": "Loading system-wide admin overview",
        "ja": "システム全体概要を取得中",
    },
    "list_admin_buildings": {
        "vi": "Đang tải danh sách tòa nhà quản trị",
        "en": "Loading admin building directory",
        "ja": "管理対象の建物一覧を取得中",
    },
    "list_admin_reports": {
        "vi": "Đang tải danh sách báo cáo tình trạng bàn",
        "en": "Loading desk issue reports",
        "ja": "不具合報告一覧を取得中",
    },
    "get_ai_router_status": {
        "vi": "Đang kiểm tra trạng thái 9Router & RTK",
        "en": "Checking 9Router & RTK status",
        "ja": "9Router・RTK状態を確認中",
    },
    "get_ai_usage_summary": {
        "vi": "Đang tổng hợp thống kê token AI",
        "en": "Summarizing AI token usage metrics",
        "ja": "AIトークン使用量を集計中",
    },
    "triage_admin_report": {
        "vi": "Đang chuẩn bị xử lý báo cáo sự cố bàn",
        "en": "Preparing desk issue report triage",
        "ja": "不具合報告の対応処理を準備中",
    },
    "toggle_admin_building": {
        "vi": "Đang chuẩn bị cập nhật trạng thái tòa nhà",
        "en": "Preparing building PowerLink toggle",
        "ja": "建物の有効化設定変更を準備中",
    },
}


_TOOL_NAMES_SORTED = tuple(sorted(TOOL_DEFINITIONS.keys(), key=len, reverse=True))
_TOOL_NAME_PATTERN_STR = "|".join(re.escape(name) for name in _TOOL_NAMES_SORTED)
_TOOL_NAME_PHRASE_RE = re.compile(
    rf"(?:\b(?:như|qua|bằng|theo|từ|với|via|using|with|like|such as|hoặc|và|or|and)\s+)?"
    rf"`?(?:{_TOOL_NAME_PATTERN_STR})`?(?:\s*\([^)]*\))?",
    re.IGNORECASE,
)
_TOOL_NAME_EXACT_RE = re.compile(rf"`?\b(?:{_TOOL_NAME_PATTERN_STR})\b`?")
_PSEUDO_TOOL_BLOCK_RE = re.compile(
    r"(?:<tool_call\b[^>]*>.*?(?:</tool_call>|$)"
    r"|<function=[^>]*>.*?(?:</function>|$)"
    r"|<function\b[^>]*>.*?</function>"
    r"|```(?:json)?\s*[\{\[].*?(?:\"name\"|\"function\"|\"pendingConfirmation\").*?```"
    r"|\{[^{}]*(?:\"name\"|\"function\")\s*:\s*\"[^\"]+\"[^{}]*(?:\"arguments\"|\"parameters\")[^{}]*\})",
    re.DOTALL | re.IGNORECASE,
)
_INLINE_GUEST_ID_RE = re.compile(r"\bG_[0-9a-fA-F]{4,}\b", re.IGNORECASE)
_NARRATION_SENTENCE_RE = re.compile(
    r"(?:"
    r"(?:se|can|dang|will|going to|'ll)\s+(?:goi|su dung|dung|chay|kich hoat|call|invoke|run|execute|use)\s+"
    r"(?:cong cu|ham|chuc nang|tool|function)"
    r"|cong cu thich hop"
    r"|cong cu phu hop"
    r"|goi cong cu"
    r"|appropriate tool"
    r"|suitable tool"
    r"|call(?:ing)?\s+(?:the\s+)?(?:tool|function)"
    r"|ツール.*呼び出"
    r")",
    re.IGNORECASE,
)
_GREETING_DANGLING_COMMA_RE = re.compile(
    r"\b(Chào|Xin chào|Hello|Hi|Hey|こんにちは)\s*,\s*",
    re.IGNORECASE,
)


def strip_emojis(text: str, *, strip_whitespace: bool = True) -> str:
    cleaned = normalize_typography(_EMOJI_RANGE_RE.sub("", text))
    return cleaned.strip() if strip_whitespace else cleaned


def sanitize_assistant_reply(
    text: str,
    *,
    strip_whitespace: bool = True,
) -> str:
    """Strip CoT tags, pseudo-tool syntax, narration filler, leaked tool IDs, and G_ IDs."""
    if not text:
        return ""

    cleaned = _PSEUDO_TOOL_BLOCK_RE.sub("", text)

    # Replace leaked guest IDs in greetings or prose cleanly.
    cleaned = _INLINE_GUEST_ID_RE.sub("", cleaned)
    cleaned = _GREETING_DANGLING_COMMA_RE.sub(
        lambda m: "Xin chào, " if m.group(1).lower() in ("chào", "xin chào") else f"{m.group(1)}, ",
        cleaned,
    )

    # Filter paragraph-by-paragraph and sentence-by-sentence to drop pure tool narration.
    paragraphs = re.split(r"(\n\s*\n)", cleaned)
    rebuilt_parts: list[str] = []
    for part in paragraphs:
        if not part or re.fullmatch(r"\n\s*\n", part):
            rebuilt_parts.append(part)
            continue
        sentences = re.split(r"(?<=[.!?。])\s+", part)
        kept_sentences: list[str] = []
        for sent in sentences:
            folded_sent = _fold_vi(sent)
            if _NARRATION_SENTENCE_RE.search(folded_sent):
                continue
            if _TOOL_NAME_EXACT_RE.search(sent):
                sent = _TOOL_NAME_PHRASE_RE.sub("", sent)
                sent = re.sub(
                    r"\s+(?:hoặc|và|như|qua|bằng|or|and|via|using)\s*(?=[.,!?。]|$)",
                    "",
                    sent,
                    flags=re.IGNORECASE,
                )
            sent = re.sub(r"[ \t]{2,}", " ", sent)
            sent = re.sub(r"\s+([,.!?。])", r"\1", sent)
            sent = re.sub(r"\(\s*\)", "", sent)
            sent_stripped = sent.strip()
            if sent_stripped and not re.fullmatch(r"[.,!?。\s]+", sent_stripped):
                kept_sentences.append(sent_stripped)
        if kept_sentences:
            rebuilt_parts.append(" ".join(kept_sentences))

    result = "".join(rebuilt_parts)
    result = re.sub(r"\n{3,}", "\n\n", result)
    result = strip_emojis(result, strip_whitespace=strip_whitespace)
    if result and re.fullmatch(r"[.,!?。\s]+", result):
        return ""
    return result


class StreamingDeltaSanitizer:
    """Sliding-window lookahead buffer preventing mid-stream tool/tag/narration leaks."""

    _LOOKAHEAD_TAIL_CHARS = 64
    _UNSENT_TRIGGER_RE = re.compile(
        r"(?:<|```|\{\s*\"(?:name|function)\"|G_[0-9a-fA-F]{2,}|"
        r"(?:get|list|create|check|extend|cancel|leave|report|lookup|staff|triage|toggle)_[a-z0-9_]*|"
        r"công\s*cụ|cong\s*cu|call\s+(?:the\s+)?(?:tool|function)|appropriate\s+tool|ツール)",
        re.IGNORECASE,
    )
    _PREAMBLE_HOLD_CHARS = 2400

    def __init__(self, *, strip_cot_fn: Callable[[str], str]) -> None:
        self._strip_cot_fn = strip_cot_fn
        self._buf: str = ""
        self._preamble_resolved: bool = False

    def _has_open_block(self, text: str) -> bool:
        if "```" in text and text.count("```") % 2 == 1:
            return True
        if "<tool_call" in text.lower() and "</tool_call>" not in text.lower():
            return True
        if "<function=" in text.lower() and "</function>" not in text.lower():
            return True
        for tag in ("think", "thought", "subconscious_stream", "metacognitive_audit"):
            if f"<{tag}" in text.lower() and f"</{tag}>" not in text.lower():
                return True
        if "{" in text and text.count("{") > text.count("}"):
            return True
        return False

    def feed(self, raw_chunk: str) -> str:
        piece = strip_emojis(raw_chunk, strip_whitespace=False)
        if not piece:
            return ""
        self._buf += piece

        if not self._preamble_resolved:
            stripped_head = self._buf.lstrip()
            looks_like_preamble = bool(
                stripped_head
                and (
                    stripped_head[0] in ("{", "[", "<", "`")
                    or any(
                        stripped_head.lower().startswith(p)
                        for p in ("here's", "here is", "okay,", "let me", "thinking", "step-by-step")
                    )
                )
            )
            if looks_like_preamble and len(self._buf) < self._PREAMBLE_HOLD_CHARS:
                return ""
            self._buf = self._strip_cot_fn(self._buf)
            self._preamble_resolved = True

        if self._has_open_block(self._buf):
            return ""

        # Emit completed sentences only when they are cleanly separated from trailing lookahead.
        boundary = max(
            self._buf.rfind(". "),
            self._buf.rfind("! "),
            self._buf.rfind("? "),
            self._buf.rfind("。"),
            self._buf.rfind("\n"),
        )
        if boundary != -1:
            split_idx = boundary + (1 if self._buf[boundary] in ("\n", "。") else 2)
            head = self._buf[:split_idx]
            tail = self._buf[split_idx:]
            if not self._has_open_block(head):
                had_trailing_space = head.endswith((" ", "\t"))
                had_trailing_newline = head.endswith("\n")
                sanitized_head = sanitize_assistant_reply(
                    self._strip_cot_fn(head),
                    strip_whitespace=False,
                )
                self._buf = tail
                if sanitized_head:
                    if had_trailing_newline and not sanitized_head.endswith("\n"):
                        sanitized_head += "\n"
                    elif had_trailing_space and not sanitized_head.endswith((" ", "\t", "\n")):
                        sanitized_head += " "
                return sanitized_head
            return ""

        if (
            len(self._buf) > self._LOOKAHEAD_TAIL_CHARS * 2
            and not self._UNSENT_TRIGGER_RE.search(self._buf)
        ):
            emit_len = len(self._buf) - self._LOOKAHEAD_TAIL_CHARS
            safe_break = self._buf.rfind(" ", 0, emit_len)
            if safe_break > 0:
                emit_len = safe_break + 1
            head = self._buf[:emit_len]
            self._buf = self._buf[emit_len:]
            return sanitize_assistant_reply(self._strip_cot_fn(head), strip_whitespace=False)

        return ""

    def flush(self) -> str:
        if not self._buf:
            return ""
        remaining = self._strip_cot_fn(self._buf)
        self._buf = ""
        cleaned = sanitize_assistant_reply(remaining, strip_whitespace=False)
        return cleaned if cleaned.strip() else ""


def _format_sse(event_name: str, payload: dict[str, Any]) -> str:
    return f"event: {event_name}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _is_raw_tool_leak(text: str) -> bool:
    s = text.strip()
    if not s:
        return False
    if (
        s.startswith("{")
        and s.endswith("}")
        and any(
            k in s
            for k in (
                '"name"',
                '"arguments"',
                '"function"',
                '"parameters"',
                '"pendingConfirmation"',
                '"availableBatteries"',
            )
        )
    ):
        return True
    if s.startswith("[") and s.endswith("]") and ('"name"' in s or '"function"' in s):
        return True
    if s.startswith("<function") or s.startswith("<tool_call"):
        return True
    if s.startswith("```") and any(k in s for k in ('"name"', '"arguments"', '"function"')):
        return True
    return False


def _extract_pseudo_tool_calls(text: str) -> list[dict[str, Any]]:
    calls: list[dict[str, Any]] = []
    if not text:
        return calls

    clean = text.strip()
    if clean.startswith("```"):
        lines = clean.splitlines()
        if len(lines) >= 2 and lines[0].startswith("```") and lines[-1].startswith("```"):
            clean = "\n".join(lines[1:-1]).strip()

    if "{" in clean and "}" in clean:
        parsed = None
        try:
            parsed = json.loads(clean)
        except ValueError:
            start, end = clean.find("{"), clean.rfind("}")
            if start != -1 and end > start:
                try:
                    parsed = json.loads(clean[start : end + 1])
                except ValueError:
                    pass
        if parsed is not None:
            items = parsed if isinstance(parsed, list) else [parsed]
            for item in items:
                if not isinstance(item, dict):
                    continue
                if "name" in item and ("arguments" in item or "parameters" in item):
                    raw_args = item.get("arguments", item.get("parameters"))
                    if isinstance(raw_args, str):
                        try:
                            raw_args = json.loads(raw_args)
                        except ValueError:
                            raw_args = {}
                    calls.append(
                        {
                            "name": str(item["name"]).strip(),
                            "args": raw_args if isinstance(raw_args, dict) else {},
                        }
                    )
                elif "function" in item and isinstance(item["function"], dict):
                    fn = item["function"]
                    raw_args = fn.get("arguments", {})
                    if isinstance(raw_args, str):
                        try:
                            raw_args = json.loads(raw_args)
                        except ValueError:
                            raw_args = {}
                    calls.append(
                        {
                            "name": str(fn.get("name", "")).strip(),
                            "args": raw_args if isinstance(raw_args, dict) else {},
                        }
                    )
            if calls:
                return calls

    for fn_name, raw_args_str in re.findall(
        r"<function=([a-zA-Z0-9_]+)[^>]*>(.*?)(?:</function>|$)",
        text,
        re.DOTALL,
    ):
        if "<parameter=" in raw_args_str:
            continue
        start, end = raw_args_str.find("{"), raw_args_str.rfind("}")
        if start != -1 and end > start:
            try:
                args = json.loads(raw_args_str[start : end + 1])
                if isinstance(args, dict):
                    calls.append({"name": fn_name, "args": args})
            except ValueError:
                pass

    for block in re.findall(r"<tool_call>(.*?)</tool_call>", text, re.DOTALL):
        fn_match = re.search(r"<function=([a-zA-Z0-9_]+)>", block)
        if not fn_match:
            continue
        params = re.findall(r"<parameter=([a-zA-Z0-9_]+)>(.*?)</parameter>", block, re.DOTALL)
        if params:
            calls.append({"name": fn_match.group(1), "args": {k: v.strip() for k, v in params}})

    return calls


def _strip_accents(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text.replace("đ", "d").replace("Đ", "D"))
    return "".join(c for c in nfkd if not unicodedata.combining(c)).lower()


def _repair_unicode_args(args: dict[str, Any], user_message: str) -> dict[str, Any]:
    """Restore Vietnamese accents when a model strips diacritics in note/query arguments."""
    if not args or not user_message:
        return args
    user_words = user_message.split()
    accent_map = {_strip_accents(w): w for w in user_words if _strip_accents(w) != w.lower()}
    if not accent_map:
        return args

    repaired: dict[str, Any] = {}
    for key, val in args.items():
        if (
            isinstance(val, str)
            and key in ("note", "resolutionNote", "conditionNote")
            and _strip_accents(val) == val.lower()
        ):
            fixed_tokens = [accent_map.get(tok.lower(), tok) for tok in val.split()]
            repaired[key] = " ".join(fixed_tokens)
        else:
            repaired[key] = val
    return repaired


class AiOrchestrator:
    """Multi-step ReAct agent loop with 9Router, RTK compression, and 2-tier confirmation."""

    def __init__(
        self,
        *,
        llm_router: LlmRouter,
        config_svc: ConfigService | None = None,
        conv_svc: ConversationService | None = None,
        bc: BackendClient | None = None,
        clock: Callable[[], float] | None = None,
        turn_budget_s: float = 28.0,
    ) -> None:
        self.llm_router = llm_router
        self.config_svc = config_svc or config_service
        self.conv_svc = conv_svc or conversation_service
        self.bc = bc or backend_client
        self._clock: Callable[[], float] = clock or time.monotonic
        self._turn_budget_s: float = max(1.0, turn_budget_s)
        self._shift_cache_text: str | None = None
        self._shift_cached_at: float = 0.0

    def _remaining_turn_budget(self, started: float) -> float:
        return self._turn_budget_s - max(0.0, self._clock() - started)

    def _tight_budget_threshold(self) -> float:
        return min(6.5, self._turn_budget_s * 0.25)

    def _synth_min_budget(self) -> float:
        return min(3.0, self._turn_budget_s * 0.15)

    @staticmethod
    def _fast_pending_action_reply(pending_action: dict[str, Any], language: str) -> str:
        summary = str(pending_action.get("summary") or pending_action.get("tool") or "").strip()
        if language == "en":
            return f"Action ready: {summary}. Please confirm on the card below to execute."
        if language == "ja":
            return f"操作の準備ができました：{summary}。下の確認カードで確定してください。"
        return f"Đã chuẩn bị thao tác: {summary}. Vui lòng bấm Xác nhận trên thẻ bên dưới để thực hiện."

    async def _get_shift_snapshot(self, language: str) -> str | None:
        now = self._clock()
        if self._shift_cache_text and (now - self._shift_cached_at) < 30.0:
            return self._shift_cache_text
        try:
            data = await self.bc.get_current_shift(language=language)
            current = data.get("currentShift") or {}
            code = current.get("code")
            start = current.get("startTime")
            end = current.get("endTime")
            if code:
                snapshot = f"{code} ({start}-{end})"
                self._shift_cache_text = snapshot
                self._shift_cached_at = now
                return snapshot
        except Exception as exc:
            logger.debug("[Orchestrator] Shift snapshot fetch skipped: %s", exc)
        return None

    @staticmethod
    def _classify_complexity(message: str, config: AiConfigView) -> tuple[str, str, float]:
        words = message.strip().split()
        if len(words) <= 12 and _SIMPLE_QUERY_RE.search(message):
            effort = "low" if config.reasoning_effort != "low" else config.reasoning_effort
            return "simple", effort, min(config.temperature, 0.2)
        return "complex", config.reasoning_effort, config.temperature

    @staticmethod
    def _tool_status_label(tool_name: str, language: str) -> str:
        entry = _TOOL_LABELS.get(tool_name)
        if entry:
            return entry.get(language, entry["en"])
        if language == "en":
            return "Checking live system data"
        if language == "ja":
            return "システムデータを確認中"
        return "Đang kiểm tra dữ liệu hệ thống"

    @staticmethod
    def _fallback_unavailable_message(language: str) -> str:
        if language == "en":
            return "HustPower AI providers are currently busy or unreachable. Please try again in a moment."
        if language == "ja":
            return "現在AIプロバイダーが混み合っています。しばらくしてから再度お試しください。"
        return "Hệ thống AI hiện đang bận hoặc tạm thời gián đoạn kết nối. Vui lòng thử lại sau ít phút."

    @staticmethod
    def _fallback_from_tool_outputs(
        tool_outputs: list[tuple[str, dict[str, Any]]],
        language: str,
        user_message: str,
    ) -> str | None:
        if not tool_outputs:
            return None

        counters_by_code: dict[str, dict[str, Any]] = {}
        out_of_stock_target: str | None = None
        nearest_counter: dict[str, Any] | None = None
        rooms: list[dict[str, Any]] = []
        floor_map: dict[str, Any] | None = None
        room_map: dict[str, Any] | None = None
        lending_status: dict[str, Any] | None = None

        for fn_name, payload in tool_outputs:
            if fn_name == "create_hold_5m" and payload.get("code") == "OUT_OF_STOCK":
                out_of_stock_target = str(payload.get("counterCode") or "").strip().upper() or None
                nearest_raw = payload.get("nearestAvailableCounter")
                if isinstance(nearest_raw, dict):
                    nearest_counter = nearest_raw
            elif fn_name == "list_counters" and isinstance(payload.get("counters"), list):
                for item in payload["counters"]:
                    if isinstance(item, dict) and item.get("code"):
                        counters_by_code[str(item["code"]).upper()] = item
            elif fn_name == "search_rooms" and isinstance(payload.get("rooms"), list):
                rooms = [r for r in payload["rooms"] if isinstance(r, dict)]
            elif fn_name == "get_floor_map" and isinstance(payload, dict) and payload.get("buildingCode"):
                floor_map = payload
            elif fn_name == "get_room_map" and isinstance(payload.get("room"), dict):
                room_map = payload
            elif (
                fn_name == "get_my_lending_status" and isinstance(payload, dict) and not payload.get("error")
            ):
                lending_status = payload

        mentioned_counters = list(
            dict.fromkeys(m.upper() for m in _EXPLICIT_COUNTER_CODE_RE.findall(user_message))
        )
        if not out_of_stock_target and counters_by_code:
            for code in mentioned_counters:
                entry = counters_by_code.get(code)
                if entry is not None and int(entry.get("availableBatteries") or 0) <= 0:
                    out_of_stock_target = code
                    if isinstance(entry.get("nearestAvailableCounter"), dict):
                        nearest_counter = entry["nearestAvailableCounter"]
                    break

        if out_of_stock_target or counters_by_code:
            avail_items: list[tuple[str, int]] = []
            seen_codes: set[str] = set()
            if nearest_counter and nearest_counter.get("code"):
                nc_code = str(nearest_counter["code"]).upper()
                nc_avail = int(nearest_counter.get("availableBatteries") or 0)
                if nc_avail > 0 and nc_code != out_of_stock_target:
                    avail_items.append((nc_code, nc_avail))
                    seen_codes.add(nc_code)
            target_bldg = (
                out_of_stock_target.split("-")[0]
                if out_of_stock_target and "-" in out_of_stock_target
                else ""
            )
            sorted_counters = sorted(
                counters_by_code.values(),
                key=lambda c: (
                    0 if target_bldg and str(c.get("buildingCode") or "").upper() == target_bldg else 1,
                    -int(c.get("availableBatteries") or 0),
                    str(c.get("code") or ""),
                ),
            )
            for c in sorted_counters:
                c_code = str(c.get("code") or "").upper()
                c_avail = int(c.get("availableBatteries") or 0)
                if c_code and c_avail > 0 and c_code not in seen_codes and c_code != out_of_stock_target:
                    avail_items.append((c_code, c_avail))
                    seen_codes.add(c_code)

            if out_of_stock_target:
                if language == "en":
                    if avail_items:
                        alt_str = ", ".join(f"{code} ({cnt} available)" for code, cnt in avail_items[:4])
                        return (
                            f"Counter {out_of_stock_target} is currently out of 100W power banks "
                            f"(0 available). Nearest available alternatives: {alt_str}."
                        )
                    return (
                        f"Counter {out_of_stock_target} currently has 0 available 100W power banks, "
                        "and no nearby counters currently have stock."
                    )
                if language == "ja":
                    if avail_items:
                        alt_str = "、".join(f"{code}（残り{cnt}台）" for code, cnt in avail_items[:4])
                        return (
                            f"{out_of_stock_target}カウンターは現在100Wモバイルバッテリーの在庫切れ"
                            f"（残り0台）です。利用可能な代替カウンター: {alt_str}。"
                        )
                    return f"{out_of_stock_target}カウンターは現在100Wモバイルバッテリーの在庫がありません。"
                if avail_items:
                    alt_str = ", ".join(f"{code} (còn {cnt} pin)" for code, cnt in avail_items[:4])
                    return (
                        f"Quầy {out_of_stock_target} hiện tạm hết pin 100W (0 pin khả dụng). "
                        f"Bạn có thể chuyển sang quầy còn pin gần nhất: {alt_str}."
                    )
                return (
                    f"Quầy {out_of_stock_target} hiện tạm hết pin 100W (0 pin khả dụng) "
                    "và hiện chưa có quầy khác còn pin."
                )

            if avail_items:
                if language == "en":
                    items_str = ", ".join(f"{code} ({cnt} available)" for code, cnt in avail_items[:5])
                    return f"Counters with available 100W power banks: {items_str}."
                if language == "ja":
                    items_str = "、".join(f"{code}（残り{cnt}台）" for code, cnt in avail_items[:5])
                    return f"現在利用可能な100Wモバイルバッテリーカウンター: {items_str}。"
                items_str = ", ".join(f"{code} (còn {cnt} pin)" for code, cnt in avail_items[:5])
                return f"Các quầy hiện còn pin 100W khả dụng: {items_str}."

        if rooms:
            summaries: list[str] = []
            for room in rooms[:5]:
                r_code = str(room.get("code") or "").strip()
                if not r_code:
                    continue
                ports = room.get("availableOutlets", room.get("availablePorts"))
                if ports is not None:
                    summaries.append(
                        f"{r_code} ({ports} free)"
                        if language == "en"
                        else f"{r_code}（空き{ports}口）"
                        if language == "ja"
                        else f"{r_code} ({ports} cổng trống)"
                    )
                else:
                    summaries.append(r_code)
            if summaries:
                joined = ", ".join(summaries)
                if language == "en":
                    return f"Available study rooms matching your request: {joined}."
                if language == "ja":
                    return f"条件に一致する利用可能な自習室: {joined}。"
                return f"Các phòng học hiện còn chỗ và ổ cắm phù hợp: {joined}."

        if room_map:
            r_obj = room_map.get("room") or {}
            r_code = str(r_obj.get("code") or "").strip()
            is_view_only = bool(room_map.get("viewOnly") or r_obj.get("viewOnly"))
            guidance = room_map.get("contextualGuidance")
            nearest = (
                str(guidance.get("nearestActiveBuildingCode") or "").strip()
                if isinstance(guidance, dict)
                else ""
            )
            if r_code and is_view_only:
                if language == "en":
                    extra = f" Nearest PowerLink building: {nearest}." if nearest else ""
                    return f"Room {r_code} is view-only (no PowerLink desks or outlets yet).{extra}"
                if language == "ja":
                    extra = f" 最寄りのPowerLink建物: {nearest}。" if nearest else ""
                    return f"{r_code}は閲覧専用です（PowerLinkの座席・コンセント未設置）。{extra}"
                extra = f" Tòa PowerLink gần nhất: {nearest}." if nearest else ""
                return f"Phòng {r_code} hiện ở chế độ chỉ xem (chưa lắp ổ cắm PowerLink).{extra}"
            free_ports = r_obj.get("availableOutlets", r_obj.get("availablePorts"))
            ports_display = free_ports if free_ports is not None else "-"
            if r_code:
                if language == "en":
                    return f"Room {r_code} currently has {ports_display} available outlets."
                if language == "ja":
                    return f"{r_code}の空きコンセント情報（空き: {ports_display}口）。"
                return f"Phòng {r_code} hiện có {ports_display} cổng ổ cắm trống."

        if floor_map:
            b_code = str(floor_map.get("buildingCode") or "").strip()
            f_num = floor_map.get("floorNumber")
            f_meta = floor_map.get("floorMeta") or {}
            has_verified = f_meta.get("hasVerifiedRooms", True)
            f_rooms = floor_map.get("rooms") or []
            if b_code and f_num is not None:
                if has_verified is False:
                    if language == "en":
                        return f"{b_code} floor {f_num} has no verified room data yet."
                    if language == "ja":
                        return f"{b_code}棟{f_num}階には検証済みの部屋データがまだありません。"
                    return f"Tầng {f_num} tòa {b_code} hiện chưa có dữ liệu phòng đã xác minh."
                if language == "en":
                    return f"{b_code} floor {f_num} has {len(f_rooms)} verified room(s)."
                if language == "ja":
                    return f"{b_code}棟{f_num}階には{len(f_rooms)}件の検証済み部屋があります。"
                return f"Tầng {f_num} tòa {b_code} hiện có {len(f_rooms)} phòng đã xác minh."

        if lending_status is not None:
            active_hold = lending_status.get("activeHold")
            active_loan = lending_status.get("activeLoan")
            if isinstance(active_hold, dict) and active_hold.get("holdId"):
                c_code = str(active_hold.get("counterCode") or "")
                if language == "en":
                    return f"You have an active 5-minute hold ({active_hold['holdId']}) at counter {c_code}."
                if language == "ja":
                    return f"{c_code}で有効な5分間取り置き（{active_hold['holdId']}）があります。"
                return f"Bạn đang có lượt giữ pin 5 phút ({active_hold['holdId']}) tại quầy {c_code}."
            if isinstance(active_loan, dict) and active_loan.get("loanId"):
                c_code = str(active_loan.get("counterCode") or "")
                loan_id = active_loan["loanId"]
                if language == "en":
                    return f"You currently have an active 100W loan ({loan_id}) from counter {c_code}."
                if language == "ja":
                    return f"{c_code}からの100Wバッテリー貸出中（{loan_id}）です。"
                return f"Bạn đang mượn pin 100W ({loan_id}) tại quầy {c_code}."
            if language == "en":
                return "You currently have no active 5-minute battery hold or 100W power-bank loan."
            if language == "ja":
                return "現在、有効な5分間取り置きや100Wバッテリーの貸出はありません。"
            return "Hiện tại bạn chưa có lượt giữ chỗ hay lượt mượn pin 100W nào đang hoạt động."

        return None

    @staticmethod
    def _fallback_loop_synthesis_prompt(language: str) -> str:
        if language == "en":
            return (
                "Synthesize a clear, direct final response in English using only "
                "the verified information above. Never mention internal tool names or use emoji."
            )
        if language == "ja":
            return (
                "上記の確認済み情報のみを使って、正確で自然な日本語の最終回答を"
                "直接作成してください。ツール名の言及や絵文字は使用しないでください。"
            )
        return (
            "Dựa vào đúng thông tin đã xác minh ở trên, hãy trả lời trực tiếp, tự nhiên "
            "và chính xác bằng tiếng Việt có dấu. Không nhắc tên công cụ nội bộ và không dùng emoji."
        )

    def _has_orcarouter_in_plan(self, config: AiConfigView) -> bool:
        if config.primary_provider == "orcarouter":
            return True
        providers = getattr(self.llm_router, "providers", None) or {}
        orca = providers.get("orcarouter")
        return bool(orca is not None and getattr(orca, "has_keys", False))

    @staticmethod
    def _starts_like_tool_leak_prefix(text: str) -> bool:
        stripped = text.lstrip()
        return bool(stripped and stripped[0] in ("{", "[", "<", "`"))

    def _compress_tool_output(
        self,
        tool_name: str,
        raw_obj: dict[str, Any],
        config: AiConfigView,
    ) -> tuple[str, int]:
        raw_json = json.dumps(raw_obj, ensure_ascii=False)
        if not config.rtk_compression_enabled or len(raw_json) <= 250:
            return raw_json, 0
        before = len(raw_json)
        compressed = self.llm_router.rtk.compress(raw_json, max_chars=2400, max_lines=40)
        saved = max(0, before - len(compressed))
        return compressed, saved

    async def _run_react_tools(
        self,
        *,
        tool_calls: list[dict[str, Any]],
        principal: AiPrincipal,
        language: str,
        config: AiConfigView,
        conversation_id: str,
        user_message: str,
        tools_used: list[str],
        state_changed: list[str],
        links: list[dict[str, str]],
        pending_actions: list[dict[str, Any]],
        step_index: int,
        ui_context: dict[str, str | None] | None = None,
        status_sink: list[dict[str, Any]] | None = None,
        read_cache: dict[tuple[str, str], ToolOutcome] | None = None,
        raw_outputs_sink: list[tuple[str, dict[str, Any]]] | None = None,
    ) -> list[dict[str, Any]]:
        """Execute a batch of tool calls (parallel for reads, sequential for mutations)."""
        if len(tool_calls) > _MAX_TOOL_CALLS_PER_STEP:
            logger.warning(
                "[Orchestrator] Capping tool_calls from %d to %d on step %d",
                len(tool_calls),
                _MAX_TOOL_CALLS_PER_STEP,
                step_index,
            )
            tool_calls = tool_calls[:_MAX_TOOL_CALLS_PER_STEP]

        known_counter_codes: set[str] | None = None
        parsed_calls: list[tuple[str, str, dict[str, Any], str | None]] = []
        for idx, tc in enumerate(tool_calls):
            if not isinstance(tc, dict):
                parsed_calls.append(
                    (f"call_{step_index}_{idx}", "", {}, "Malformed tool call entry: expected object.")
                )
                continue
            call_id = str(tc.get("id") or f"call_{step_index}_{idx}")
            fn_obj = tc.get("function")
            if not isinstance(fn_obj, dict):
                parsed_calls.append((call_id, "", {}, "Malformed tool call function: expected object."))
                continue
            raw_fn_name = str(fn_obj.get("name") or "").strip()
            fn_name = (
                raw_fn_name.lower()
                if raw_fn_name not in TOOL_DEFINITIONS and raw_fn_name.lower() in TOOL_DEFINITIONS
                else raw_fn_name
            )
            raw_args = fn_obj.get("arguments")
            parse_err: str | None = None
            if raw_args is None or raw_args == "":
                args: dict[str, Any] = {}
            elif isinstance(raw_args, dict):
                args = dict(raw_args)
            elif isinstance(raw_args, str):
                try:
                    decoded = json.loads(raw_args)
                except (TypeError, ValueError):
                    decoded = None
                if isinstance(decoded, dict):
                    args = decoded
                else:
                    args = {}
                    parse_err = "Tool call arguments JSON must decode to an object."
            else:
                args = {}
                parse_err = "Tool call arguments must be a JSON string or object."
            if parse_err is None:
                args = _repair_unicode_args(args, user_message)
                folded_msg = _fold_vi(user_message)
                if (
                    fn_name == "check_in_desk"
                    and "center_no_outlet" in folded_msg
                    and not args.get("deskId")
                    and not args.get("deskCode")
                ):
                    args["deskCode"] = "CENTER_NO_OUTLET"
                if fn_name in ("create_hold_5m", "staff_checkout"):
                    if _NO_EXTENSION_CORD_RE.search(folded_msg):
                        args["needExtensionCord"] = False
                    elif not args.get("needExtensionCord") and _WANTS_EXTENSION_CORD_RE.search(folded_msg):
                        args["needExtensionCord"] = True
                if fn_name == "create_hold_5m":
                    explicit_counters = list(
                        dict.fromkeys(m.upper() for m in _EXPLICIT_COUNTER_CODE_RE.findall(user_message))
                    )
                    llm_supplied_counter = bool(
                        args.get("counterCode") or args.get("counterId") or args.get("buildingCode")
                    )
                    is_switch_context = bool(_COUNTER_SWITCH_OR_OOS_RE.search(folded_msg))
                    if (
                        len(explicit_counters) == 1
                        and str(args.get("counterCode") or "").strip().upper() != explicit_counters[0]
                        and not (llm_supplied_counter and is_switch_context)
                    ):
                        if known_counter_codes is None and hasattr(self.bc, "list_counters"):
                            try:
                                counters_list = await self.bc.list_counters(language=language)
                                known_counter_codes = {
                                    str(c.get("code") or "").strip().upper()
                                    for c in (counters_list or [])
                                    if isinstance(c, dict) and c.get("code")
                                }
                            except Exception:
                                known_counter_codes = set()
                        if not llm_supplied_counter or (
                            known_counter_codes is not None and explicit_counters[0] in known_counter_codes
                        ):
                            args["counterCode"] = explicit_counters[0]
                            args.pop("counterId", None)
                            args.pop("buildingCode", None)
            parsed_calls.append((call_id, fn_name, args, parse_err))

        has_mutation = any(name in ALL_MUTATION_TOOLS for _, name, _, _ in parsed_calls)

        async def _exec_one(
            call_id: str,
            fn_name: str,
            args: dict[str, Any],
            parse_err: str | None,
        ) -> tuple[str, str, ToolOutcome, bool]:
            if parse_err is not None:
                if status_sink is not None:
                    status_sink.append(
                        {
                            "step": step_index,
                            "tool": fn_name,
                            "label": self._tool_status_label(fn_name, language),
                        }
                    )
                return (
                    call_id,
                    fn_name,
                    ToolOutcome(
                        output={"error": True, "code": "VALIDATION_ERROR", "detail": parse_err},
                        is_error=True,
                    ),
                    False,
                )
            cache_key: tuple[str, str] | None = None
            if read_cache is not None and fn_name and fn_name not in ALL_MUTATION_TOOLS:
                cache_key = (fn_name, json.dumps(args, sort_keys=True, ensure_ascii=False))
                cached = read_cache.get(cache_key)
                if cached is not None:
                    return (
                        call_id,
                        fn_name,
                        ToolOutcome(
                            output={
                                **cached.output,
                                "_cachedRepeat": True,
                                "hint": "Already retrieved in this turn; proceed directly.",
                            },
                            links=cached.links,
                            state_changed=cached.state_changed,
                            is_error=cached.is_error,
                        ),
                        True,
                    )
            if status_sink is not None:
                status_sink.append(
                    {
                        "step": step_index,
                        "tool": fn_name,
                        "label": self._tool_status_label(fn_name, language),
                    }
                )
            outcome = await execute_tool_call(
                tool_name=fn_name,
                args=args,
                principal=principal,
                language=language,
                student_auto_tools_enabled=config.student_auto_tools_enabled,
                router_status_provider=self.llm_router.get_status,
                client=self.bc,
                ui_context=ui_context,
            )
            if cache_key is not None and read_cache is not None and not outcome.is_error:
                read_cache[cache_key] = outcome
            return call_id, fn_name, outcome, False

        if len(parsed_calls) > 1 and not has_mutation:
            outcomes = await asyncio.gather(
                *[_exec_one(cid, fn, ag, err) for cid, fn, ag, err in parsed_calls]
            )
        else:
            outcomes = []
            pending_prepared = bool(pending_actions)
            for cid, fn, ag, err in parsed_calls:
                if fn in ALL_MUTATION_TOOLS and pending_prepared:
                    outcomes.append(
                        (
                            cid,
                            fn,
                            ToolOutcome(
                                output={
                                    "error": True,
                                    "code": "MULTIPLE_PENDING_ACTIONS",
                                    "detail": (
                                        "Only one pending confirmation action can be prepared per turn. "
                                        "Please let the user confirm the current action first."
                                    ),
                                },
                                is_error=True,
                            ),
                            False,
                        )
                    )
                    continue
                res_tuple = await _exec_one(cid, fn, ag, err)
                if res_tuple[2].pending_action_spec is not None:
                    pending_prepared = True
                outcomes.append(res_tuple)

        tool_messages: list[dict[str, Any]] = []
        rtk_saved_total = 0

        for call_id, fn_name, outcome, is_cached_repeat in outcomes:
            if (
                fn_name
                and fn_name not in tools_used
                and outcome.output.get("code") != "MULTIPLE_PENDING_ACTIONS"
            ):
                tools_used.append(fn_name)
            for sc in outcome.state_changed or []:
                if sc not in state_changed:
                    state_changed.append(sc)
            for lk in outcome.links or []:
                if not any(existing.get("to") == lk.get("to") for existing in links):
                    links.append(lk)

            if outcome.pending_action_spec and not pending_actions:
                spec = outcome.pending_action_spec
                now_fn = getattr(self.conv_svc, "_now_fn", None)
                current_now = now_fn() if callable(now_fn) else None
                record = build_pending_action_record(
                    conversation_id=conversation_id,
                    principal=principal,
                    tool=str(spec["tool"]),
                    params=dict(spec["params"]),
                    summary=str(spec["summary"]),
                    risk_level=str(spec.get("riskLevel") or "MEDIUM"),
                    now=current_now,
                )
                pending_actions.append(record)

            if raw_outputs_sink is not None and not is_cached_repeat and isinstance(outcome.output, dict):
                raw_outputs_sink.append((fn_name, outcome.output))

            content_str, saved_chars = self._compress_tool_output(fn_name, outcome.output, config)
            rtk_saved_total += saved_chars
            msg_entry: dict[str, Any] = {
                "role": "tool",
                "tool_call_id": call_id,
                "content": content_str,
                "_rtk_saved": saved_chars,
            }
            if is_cached_repeat:
                msg_entry["_cached_repeat"] = True
            tool_messages.append(msg_entry)

        return tool_messages

    async def prepare_turn(
        self,
        *,
        principal: AiPrincipal,
        message: str,
        conversation_id: str | None,
        language: str,
        ui_context: dict[str, str | None] | None,
    ) -> tuple[AiConfigView, str, list[dict[str, Any]], str, str, float]:
        if not principal.is_authenticated:
            title, detail = localized_error_text(
                "UNAUTHORIZED_STAFF",
                language,
                "Authentication required",
                "Sign in to use the HustPower AI assistant.",
            )
            raise ApiProblemError(
                401,
                "UNAUTHORIZED_STAFF",
                title,
                detail,
                slug="unauthorized-staff",
            )

        config = await self.config_svc.get_config()
        if principal.role == "ANONYMOUS" and not config.guest_chat_enabled:
            title, detail = localized_error_text(
                "FORBIDDEN_GUEST_CHAT",
                language,
                "Guest AI access disabled",
                "AI chat for unauthenticated guests is disabled. Please sign in.",
            )
            raise ApiProblemError(
                403,
                "FORBIDDEN_GUEST_CHAT",
                title,
                detail,
                slug="forbidden-guest-chat",
            )

        conv_id = await self.conv_svc.ensure_conversation(
            conversation_id=conversation_id,
            principal=principal,
            language=language,
            first_message=message,
        )
        history = await self.conv_svc.load_recent_llm_messages(conv_id, limit=10)
        await self.conv_svc.append_message(
            conversation_id=conv_id,
            role="user",
            content=message,
        )

        shift_snapshot = await self._get_shift_snapshot(language)
        sys_prompt = build_system_prompt(
            principal=principal,
            language=language,
            student_auto_tools_enabled=config.student_auto_tools_enabled,
            ui_context=ui_context,
            shift_summary=shift_snapshot,
            custom_system_notes=config.custom_system_notes,
        )
        llm_messages: list[dict[str, Any]] = [{"role": "system", "content": sys_prompt}]
        llm_messages.extend(history)
        llm_messages.append({"role": "user", "content": message})

        _, effort, temp = self._classify_complexity(message, config)
        return config, conv_id, llm_messages, effort, shift_snapshot or "", temp

    async def run_chat(
        self,
        *,
        principal: AiPrincipal,
        message: str,
        conversation_id: str | None,
        language: str,
        ui_context: dict[str, str | None] | None = None,
    ) -> dict[str, Any]:
        started = self._clock()
        config, conv_id, llm_messages, effort, _, temp = await self.prepare_turn(
            principal=principal,
            message=message,
            conversation_id=conversation_id,
            language=language,
            ui_context=ui_context,
        )

        tools_used: list[str] = []
        state_changed: list[str] = []
        links: list[dict[str, str]] = []
        pending_actions: list[dict[str, Any]] = []
        total_prompt_tokens = 0
        total_completion_tokens = 0
        total_rtk_saved = 0
        last_meta: dict[str, Any] = {
            "provider": config.primary_provider,
            "model": config.active_primary_model,
            "key_slot": None,
            "status": "ERROR",
            "failover_used": False,
        }
        final_reply = ""
        router_config = config.to_router_config()
        mutation_nudge_used = False
        read_nudge_used = False
        read_cache: dict[tuple[str, str], ToolOutcome] = {}
        tool_outputs: list[tuple[str, dict[str, Any]]] = []
        consecutive_repeat_steps = 0
        raw_leak_retries = 0

        for step in range(config.max_tool_steps):
            remaining_s = self._remaining_turn_budget(started)
            if pending_actions and remaining_s <= self._synth_min_budget():
                final_reply = self._fast_pending_action_reply(pending_actions[-1], language)
                break

            force_synthesis = (
                step == config.max_tool_steps - 1
                or bool(pending_actions)
                or remaining_s <= self._tight_budget_threshold()
                or consecutive_repeat_steps >= 1
            )
            scoped_tools = (
                []
                if force_synthesis
                else resolve_scoped_tools(
                    role=principal.role,
                    query=message,
                    ui_context=ui_context,
                    used_tools=tools_used,
                    student_auto_tools_enabled=config.student_auto_tools_enabled,
                )
            )
            synth_cap = 1024 if self._has_orcarouter_in_plan(config) else 450
            synth_max_tokens = (
                min(config.max_tokens, synth_cap)
                if (force_synthesis and (pending_actions or remaining_s < 14.0))
                else config.max_tokens
            )
            llm_result = await self.llm_router.complete(
                llm_messages,
                tools=scoped_tools or None,
                tool_choice="none" if (force_synthesis or not scoped_tools) else "auto",
                temperature=temp if not force_synthesis else min(temp, 0.2),
                max_tokens=synth_max_tokens,
                reasoning_effort=effort,
                router_config=router_config,
                total_timeout_s=max(2.5, remaining_s),
            )
            if not llm_result:
                if pending_actions:
                    final_reply = self._fast_pending_action_reply(pending_actions[-1], language)
                    if last_meta.get("status") == "ERROR":
                        last_meta["status"] = "FAILOVER" if last_meta.get("failover_used") else "SUCCESS"
                elif tool_fallback := self._fallback_from_tool_outputs(tool_outputs, language, message):
                    final_reply = tool_fallback
                    last_meta["status"] = "FAILOVER"
                    last_meta["failover_used"] = True
                else:
                    final_reply = self._fallback_unavailable_message(language)
                    last_meta["status"] = "ERROR"
                break

            usage = llm_result.get("usage") or {}
            total_prompt_tokens += int(usage.get("prompt_tokens") or 0)
            total_completion_tokens += int(usage.get("completion_tokens") or 0)
            if isinstance(llm_result.get("_9router"), dict):
                last_meta = llm_result["_9router"]

            msg = (llm_result.get("choices") or [{}])[0].get("message") or {}
            raw_content = str(msg.get("content") or "").strip()
            raw_tool_calls = msg.get("tool_calls")
            tool_calls = raw_tool_calls if isinstance(raw_tool_calls, list) else []

            if not tool_calls and raw_content:
                pseudo = _extract_pseudo_tool_calls(raw_content)
                if pseudo and not force_synthesis:
                    tool_calls = [
                        {
                            "id": f"call_pseudo_{step}_{idx}",
                            "type": "function",
                            "function": {
                                "name": pc["name"],
                                "arguments": json.dumps(pc["args"], ensure_ascii=False),
                            },
                        }
                        for idx, pc in enumerate(pseudo)
                    ]
                    raw_content = ""

            if tool_calls and not force_synthesis:
                llm_messages.append(
                    {
                        "role": "assistant",
                        "content": None,
                        "tool_calls": tool_calls,
                    }
                )
                tool_msgs = await self._run_react_tools(
                    tool_calls=tool_calls,
                    principal=principal,
                    language=language,
                    config=config,
                    conversation_id=conv_id,
                    user_message=message,
                    tools_used=tools_used,
                    state_changed=state_changed,
                    links=links,
                    pending_actions=pending_actions,
                    step_index=step + 1,
                    ui_context=ui_context,
                    read_cache=read_cache,
                    raw_outputs_sink=tool_outputs,
                )
                step_all_cached = bool(tool_msgs) and all(
                    bool(tm.pop("_cached_repeat", False)) for tm in tool_msgs
                )
                consecutive_repeat_steps = (consecutive_repeat_steps + 1) if step_all_cached else 0
                for tm in tool_msgs:
                    total_rtk_saved += int(tm.pop("_rtk_saved", 0))
                    llm_messages.append(tm)
                if pending_actions and self._remaining_turn_budget(started) <= self._synth_min_budget():
                    final_reply = self._fast_pending_action_reply(pending_actions[-1], language)
                    break
                continue

            if _is_raw_tool_leak(raw_content):
                if force_synthesis or raw_leak_retries >= 1:
                    if pending_actions:
                        final_reply = self._fast_pending_action_reply(pending_actions[-1], language)
                    elif tool_fallback := self._fallback_from_tool_outputs(tool_outputs, language, message):
                        final_reply = tool_fallback
                        last_meta["status"] = "FAILOVER"
                        last_meta["failover_used"] = True
                    break
                raw_leak_retries += 1
                llm_messages.append(
                    {"role": "user", "content": self._fallback_loop_synthesis_prompt(language)}
                )
                continue

            if (
                not force_synthesis
                and step < config.max_tool_steps - 1
                and self._remaining_turn_budget(started) > self._tight_budget_threshold()
            ):
                missing_reads = _should_nudge_missing_read_tool(
                    principal=principal,
                    message=message,
                    scoped_tools=scoped_tools,
                    tools_used=tools_used,
                    already_nudged=read_nudge_used,
                )
                if missing_reads:
                    read_nudge_used = True
                    auto_calls = [
                        {
                            "id": f"call_auto_read_{step}_{idx}",
                            "type": "function",
                            "function": {"name": name, "arguments": "{}"},
                        }
                        for idx, name in enumerate(missing_reads)
                    ]
                    llm_messages.append(
                        {"role": "assistant", "content": None, "tool_calls": auto_calls}
                    )
                    tool_msgs = await self._run_react_tools(
                        tool_calls=auto_calls,
                        principal=principal,
                        language=language,
                        config=config,
                        conversation_id=conv_id,
                        user_message=message,
                        tools_used=tools_used,
                        state_changed=state_changed,
                        links=links,
                        pending_actions=pending_actions,
                        step_index=step + 1,
                        ui_context=ui_context,
                        read_cache=read_cache,
                        raw_outputs_sink=tool_outputs,
                    )
                    for tm in tool_msgs:
                        total_rtk_saved += int(tm.pop("_rtk_saved", 0))
                        tm.pop("_cached_repeat", None)
                        llm_messages.append(tm)
                    continue

            if (
                not force_synthesis
                and step < config.max_tool_steps - 2
                and self._remaining_turn_budget(started) > self._tight_budget_threshold() + 3.0
                and _should_nudge_missing_mutation_tool(
                    principal=principal,
                    config=config,
                    message=message,
                    raw_content=raw_content,
                    scoped_tools=scoped_tools,
                    tools_used=tools_used,
                    pending_actions=pending_actions,
                    already_nudged=mutation_nudge_used,
                )
            ):
                mutation_nudge_used = True
                llm_messages.append({"role": "assistant", "content": raw_content})
                llm_messages.append(
                    {
                        "role": "user",
                        "content": _MUTATION_NUDGE_PROMPT,
                    }
                )
                continue

            final_reply = sanitize_assistant_reply(
                self.llm_router.strip_thinking_and_cot(raw_content)
            )
            break

        if not final_reply:
            if pending_actions:
                final_reply = self._fast_pending_action_reply(pending_actions[-1], language)
            elif tool_fallback := self._fallback_from_tool_outputs(tool_outputs, language, message):
                final_reply = tool_fallback
                last_meta["status"] = "FAILOVER"
                last_meta["failover_used"] = True
            else:
                final_reply = self._fallback_unavailable_message(language)

        latency_ms = max(0, int(round((self._clock() - started) * 1000)))
        active_pending = pending_actions[-1] if pending_actions else None
        public_pending = public_pending_action_view(active_pending)
        safe_links = [lk for lk in links if is_safe_ai_link(str(lk.get("to") or ""))]
        cards = build_cards_from_tool_outputs(
            principal=principal,
            tool_outputs=tool_outputs,
            language=language,
        )
        total_tokens = total_prompt_tokens + total_completion_tokens

        await self.conv_svc.append_message(
            conversation_id=conv_id,
            role="assistant",
            content=final_reply,
            tools_used=tools_used,
            pending_action=active_pending,
            state_changed=state_changed,
            links=safe_links,
            cards=cards,
            provider=str(last_meta.get("provider") or config.primary_provider),
            model=str(last_meta.get("model") or config.active_primary_model),
            prompt_tokens=total_prompt_tokens,
            completion_tokens=total_completion_tokens,
            latency_ms=latency_ms,
        )

        await record_usage_log(
            conversation_id=resolve_conversation_uuid(conv_id),
            user_id=principal.user_id,
            username=principal.username if principal.is_authenticated else None,
            user_role=principal.role,
            provider=str(last_meta.get("provider") or config.primary_provider),
            model=str(last_meta.get("model") or config.active_primary_model),
            key_slot=last_meta.get("key_slot"),
            prompt_tokens=total_prompt_tokens,
            completion_tokens=total_completion_tokens,
            total_tokens=total_tokens,
            rtk_chars_saved=total_rtk_saved,
            latency_ms=latency_ms,
            tool_calls_count=len(tools_used),
            status=str(last_meta.get("status") or "SUCCESS"),
            error_code="PROVIDER_UNAVAILABLE" if last_meta.get("status") == "ERROR" else None,
            failover_used=bool(last_meta.get("failover_used", False)),
            language=language,
        )

        return {
            "conversationId": conv_id,
            "role": principal.role,
            "reply": final_reply,
            "toolsUsed": tools_used,
            "pendingAction": public_pending,
            "stateChanged": state_changed,
            "links": safe_links,
            "cards": cards,
            "usage": {
                "provider": str(last_meta.get("provider") or config.primary_provider),
                "model": str(last_meta.get("model") or config.active_primary_model),
                "promptTokens": total_prompt_tokens,
                "completionTokens": total_completion_tokens,
                "totalTokens": total_tokens,
                "latencyMs": latency_ms,
            },
        }

    async def run_chat_stream(
        self,
        *,
        principal: AiPrincipal,
        message: str,
        conversation_id: str | None,
        language: str,
        ui_context: dict[str, str | None] | None = None,
        prepared: tuple[AiConfigView, str, list[dict[str, Any]], str, str, float] | None = None,
    ) -> AsyncIterator[str]:
        started = self._clock()
        if prepared is not None:
            config, conv_id, llm_messages, effort, _, temp = prepared
        else:
            config, conv_id, llm_messages, effort, _, temp = await self.prepare_turn(
                principal=principal,
                message=message,
                conversation_id=conversation_id,
                language=language,
                ui_context=ui_context,
            )

        yield _format_sse("meta", {"conversationId": conv_id, "role": principal.role})

        tools_used: list[str] = []
        state_changed: list[str] = []
        links: list[dict[str, str]] = []
        pending_actions: list[dict[str, Any]] = []
        total_prompt_tokens = 0
        total_completion_tokens = 0
        total_rtk_saved = 0
        last_meta: dict[str, Any] = {
            "provider": config.primary_provider,
            "model": config.active_primary_model,
            "key_slot": None,
            "status": "SUCCESS",
            "failover_used": False,
        }
        router_config = config.to_router_config()
        final_reply = ""
        streamed_directly = False
        mutation_nudge_used = False
        read_nudge_used = False
        read_cache: dict[tuple[str, str], ToolOutcome] = {}
        tool_outputs: list[tuple[str, dict[str, Any]]] = []
        raw_leak_retries = 0

        # Tool phase: run up to max_tool_steps - 1 ReAct iterations, then stream final synthesis
        max_tool_iters = max(0, config.max_tool_steps - 1)
        for step in range(max_tool_iters):
            remaining_s = self._remaining_turn_budget(started)
            if pending_actions or remaining_s <= self._tight_budget_threshold():
                break
            scoped_tools = resolve_scoped_tools(
                role=principal.role,
                query=message,
                ui_context=ui_context,
                used_tools=tools_used,
                student_auto_tools_enabled=config.student_auto_tools_enabled,
            )
            llm_result = await self.llm_router.complete(
                llm_messages,
                tools=scoped_tools or None,
                tool_choice="auto" if scoped_tools else "none",
                temperature=temp,
                max_tokens=config.max_tokens,
                reasoning_effort=effort,
                router_config=router_config,
                total_timeout_s=max(2.5, remaining_s),
            )
            if not llm_result:
                if pending_actions:
                    final_reply = self._fast_pending_action_reply(pending_actions[-1], language)
                    yield _format_sse("delta", {"text": final_reply})
                    streamed_directly = True
                    break
                if tool_fallback := self._fallback_from_tool_outputs(tool_outputs, language, message):
                    final_reply = tool_fallback
                    last_meta["status"] = "FAILOVER"
                    last_meta["failover_used"] = True
                    yield _format_sse("delta", {"text": final_reply})
                    streamed_directly = True
                    break
                err_msg = self._fallback_unavailable_message(language)
                problem = build_problem_detail(
                    status_code=503,
                    code="PROVIDER_UNAVAILABLE",
                    title="AI provider unavailable",
                    detail=err_msg,
                    instance="/api/v1/ai/chat",
                )
                last_meta["status"] = "ERROR"
                await record_usage_log(
                    conversation_id=resolve_conversation_uuid(conv_id),
                    user_id=principal.user_id,
                    username=principal.username if principal.is_authenticated else None,
                    user_role=principal.role,
                    provider=str(last_meta["provider"]),
                    model=str(last_meta["model"]),
                    key_slot=None,
                    prompt_tokens=total_prompt_tokens,
                    completion_tokens=total_completion_tokens,
                    total_tokens=total_prompt_tokens + total_completion_tokens,
                    rtk_chars_saved=total_rtk_saved,
                    latency_ms=max(0, int(round((self._clock() - started) * 1000))),
                    tool_calls_count=len(tools_used),
                    status="ERROR",
                    error_code="PROVIDER_UNAVAILABLE",
                    failover_used=False,
                    language=language,
                )
                yield _format_sse("error", problem)
                return

            usage = llm_result.get("usage") or {}
            total_prompt_tokens += int(usage.get("prompt_tokens") or 0)
            total_completion_tokens += int(usage.get("completion_tokens") or 0)
            if isinstance(llm_result.get("_9router"), dict):
                last_meta = llm_result["_9router"]

            msg = (llm_result.get("choices") or [{}])[0].get("message") or {}
            raw_content = str(msg.get("content") or "").strip()
            raw_tool_calls = msg.get("tool_calls")
            tool_calls = raw_tool_calls if isinstance(raw_tool_calls, list) else []

            if not tool_calls and raw_content:
                pseudo = _extract_pseudo_tool_calls(raw_content)
                if pseudo:
                    tool_calls = [
                        {
                            "id": f"call_pseudo_{step}_{idx}",
                            "type": "function",
                            "function": {
                                "name": pc["name"],
                                "arguments": json.dumps(pc["args"], ensure_ascii=False),
                            },
                        }
                        for idx, pc in enumerate(pseudo)
                    ]
                    raw_content = ""

            if tool_calls:
                llm_messages.append({"role": "assistant", "content": None, "tool_calls": tool_calls})
                status_events: list[dict[str, Any]] = []
                tool_msgs = await self._run_react_tools(
                    tool_calls=tool_calls,
                    principal=principal,
                    language=language,
                    config=config,
                    conversation_id=conv_id,
                    user_message=message,
                    tools_used=tools_used,
                    state_changed=state_changed,
                    links=links,
                    pending_actions=pending_actions,
                    step_index=step + 1,
                    ui_context=ui_context,
                    status_sink=status_events,
                    read_cache=read_cache,
                    raw_outputs_sink=tool_outputs,
                )
                for st in status_events:
                    yield _format_sse("status", st)
                step_all_cached = bool(tool_msgs) and all(
                    bool(tm.pop("_cached_repeat", False)) for tm in tool_msgs
                )
                for tm in tool_msgs:
                    total_rtk_saved += int(tm.pop("_rtk_saved", 0))
                    llm_messages.append(tm)
                if (
                    pending_actions
                    or step_all_cached
                    or self._remaining_turn_budget(started) <= self._tight_budget_threshold()
                ):
                    break
                continue

            if self._remaining_turn_budget(started) > self._tight_budget_threshold():
                missing_reads = _should_nudge_missing_read_tool(
                    principal=principal,
                    message=message,
                    scoped_tools=scoped_tools,
                    tools_used=tools_used,
                    already_nudged=read_nudge_used,
                )
                if missing_reads:
                    read_nudge_used = True
                    auto_calls = [
                        {
                            "id": f"call_auto_read_{step}_{idx}",
                            "type": "function",
                            "function": {"name": name, "arguments": "{}"},
                        }
                        for idx, name in enumerate(missing_reads)
                    ]
                    llm_messages.append(
                        {"role": "assistant", "content": None, "tool_calls": auto_calls}
                    )
                    status_events = []
                    tool_msgs = await self._run_react_tools(
                        tool_calls=auto_calls,
                        principal=principal,
                        language=language,
                        config=config,
                        conversation_id=conv_id,
                        user_message=message,
                        tools_used=tools_used,
                        state_changed=state_changed,
                        links=links,
                        pending_actions=pending_actions,
                        step_index=step + 1,
                        ui_context=ui_context,
                        status_sink=status_events,
                        read_cache=read_cache,
                        raw_outputs_sink=tool_outputs,
                    )
                    for st in status_events:
                        yield _format_sse("status", st)
                    for tm in tool_msgs:
                        total_rtk_saved += int(tm.pop("_rtk_saved", 0))
                        tm.pop("_cached_repeat", None)
                        llm_messages.append(tm)
                    break

            if (
                step < max_tool_iters - 1
                and not _is_raw_tool_leak(raw_content)
                and raw_content
                and self._remaining_turn_budget(started) > self._tight_budget_threshold() + 3.0
                and _should_nudge_missing_mutation_tool(
                    principal=principal,
                    config=config,
                    message=message,
                    raw_content=raw_content,
                    scoped_tools=scoped_tools,
                    tools_used=tools_used,
                    pending_actions=pending_actions,
                    already_nudged=mutation_nudge_used,
                )
            ):
                mutation_nudge_used = True
                llm_messages.append({"role": "assistant", "content": raw_content})
                llm_messages.append(
                    {
                        "role": "user",
                        "content": _MUTATION_NUDGE_PROMPT,
                    }
                )
                continue

            if _is_raw_tool_leak(raw_content):
                if raw_leak_retries >= 1 or step >= max_tool_iters - 1:
                    break
                raw_leak_retries += 1
                llm_messages.append(
                    {"role": "user", "content": self._fallback_loop_synthesis_prompt(language)}
                )
                continue

            if raw_content:
                final_reply = sanitize_assistant_reply(
                    self.llm_router.strip_thinking_and_cot(raw_content)
                )
                if final_reply:
                    for idx in range(0, len(final_reply), 48):
                        yield _format_sse("delta", {"text": final_reply[idx : idx + 48]})
                    streamed_directly = True
                break

        # If tools ran or loop reached synthesis step, stream final synthesis via complete_stream()
        if not streamed_directly:
            synth_remaining_s = self._remaining_turn_budget(started)
            if pending_actions and synth_remaining_s <= self._synth_min_budget():
                final_reply = self._fast_pending_action_reply(pending_actions[-1], language)
                yield _format_sse("delta", {"text": final_reply})
            else:
                stream_chunks: list[str] = []
                stream_failed = False
                stream_problem: dict[str, Any] | None = None
                delta_sanitizer = StreamingDeltaSanitizer(
                    strip_cot_fn=self.llm_router.strip_thinking_and_cot
                )
                synth_cap = 1024 if self._has_orcarouter_in_plan(config) else 450
                synth_max_tokens = (
                    min(config.max_tokens, synth_cap)
                    if (pending_actions or synth_remaining_s < 14.0)
                    else config.max_tokens
                )
                async for ev in self.llm_router.complete_stream(
                    llm_messages,
                    temperature=min(temp, 0.2),
                    max_tokens=synth_max_tokens,
                    reasoning_effort=effort,
                    router_config=router_config,
                    total_timeout_s=max(2.5, synth_remaining_s),
                ):
                    ev_type = ev.get("type")
                    if ev_type == "delta":
                        raw_piece = str(ev.get("text") or "")
                        if not raw_piece:
                            continue
                        safe_piece = delta_sanitizer.feed(raw_piece)
                        if safe_piece:
                            stream_chunks.append(safe_piece)
                            yield _format_sse("delta", {"text": safe_piece})
                    elif ev_type == "meta":
                        u = ev.get("usage") or {}
                        total_prompt_tokens += int(u.get("prompt_tokens") or 0)
                        total_completion_tokens += int(u.get("completion_tokens") or 0)
                        if isinstance(ev.get("_9router"), dict):
                            last_meta = ev["_9router"]
                    elif ev_type == "error":
                        stream_failed = True
                        if not pending_actions:
                            last_meta["status"] = "ERROR"
                            stream_problem = build_problem_detail(
                                status_code=503,
                                code="PROVIDER_UNAVAILABLE",
                                title="AI provider unavailable",
                                detail=self._fallback_unavailable_message(language),
                                instance="/api/v1/ai/chat",
                            )

                tail_piece = delta_sanitizer.flush()
                if tail_piece:
                    stream_chunks.append(tail_piece)
                    yield _format_sse("delta", {"text": tail_piece})

                if stream_failed and not stream_chunks:
                    if pending_actions:
                        final_reply = self._fast_pending_action_reply(pending_actions[-1], language)
                        yield _format_sse("delta", {"text": final_reply})
                    elif tool_fallback := self._fallback_from_tool_outputs(tool_outputs, language, message):
                        final_reply = tool_fallback
                        last_meta["status"] = "FAILOVER"
                        last_meta["failover_used"] = True
                        yield _format_sse("delta", {"text": final_reply})
                    else:
                        if stream_problem is not None:
                            yield _format_sse("error", stream_problem)
                        await record_usage_log(
                            conversation_id=resolve_conversation_uuid(conv_id),
                            user_id=principal.user_id,
                            username=principal.username if principal.is_authenticated else None,
                            user_role=principal.role,
                            provider=str(last_meta.get("provider") or config.primary_provider),
                            model=str(last_meta.get("model") or config.active_primary_model),
                            key_slot=None,
                            prompt_tokens=total_prompt_tokens,
                            completion_tokens=total_completion_tokens,
                            total_tokens=total_prompt_tokens + total_completion_tokens,
                            rtk_chars_saved=total_rtk_saved,
                            latency_ms=max(0, int(round((self._clock() - started) * 1000))),
                            tool_calls_count=len(tools_used),
                            status="ERROR",
                            error_code="PROVIDER_UNAVAILABLE",
                            failover_used=bool(last_meta.get("failover_used", False)),
                            language=language,
                        )
                        return
                else:
                    final_reply = sanitize_assistant_reply(
                        self.llm_router.strip_thinking_and_cot("".join(stream_chunks))
                    )

        if not final_reply:
            if pending_actions:
                final_reply = self._fast_pending_action_reply(pending_actions[-1], language)
            elif tool_fallback := self._fallback_from_tool_outputs(tool_outputs, language, message):
                final_reply = tool_fallback
                last_meta["status"] = "FAILOVER"
                last_meta["failover_used"] = True
            else:
                final_reply = self._fallback_unavailable_message(language)
            yield _format_sse("delta", {"text": final_reply})

        latency_ms = max(0, int(round((self._clock() - started) * 1000)))
        active_pending = pending_actions[-1] if pending_actions else None
        public_pending = public_pending_action_view(active_pending)
        safe_links = [lk for lk in links if is_safe_ai_link(str(lk.get("to") or ""))]
        cards = build_cards_from_tool_outputs(
            principal=principal,
            tool_outputs=tool_outputs,
            language=language,
        )
        total_tokens = total_prompt_tokens + total_completion_tokens

        if public_pending:
            yield _format_sse("action", public_pending)

        await self.conv_svc.append_message(
            conversation_id=conv_id,
            role="assistant",
            content=final_reply,
            tools_used=tools_used,
            pending_action=active_pending,
            state_changed=state_changed,
            links=safe_links,
            cards=cards,
            provider=str(last_meta.get("provider") or config.primary_provider),
            model=str(last_meta.get("model") or config.active_primary_model),
            prompt_tokens=total_prompt_tokens,
            completion_tokens=total_completion_tokens,
            latency_ms=latency_ms,
        )

        await record_usage_log(
            conversation_id=resolve_conversation_uuid(conv_id),
            user_id=principal.user_id,
            username=principal.username if principal.is_authenticated else None,
            user_role=principal.role,
            provider=str(last_meta.get("provider") or config.primary_provider),
            model=str(last_meta.get("model") or config.active_primary_model),
            key_slot=last_meta.get("key_slot"),
            prompt_tokens=total_prompt_tokens,
            completion_tokens=total_completion_tokens,
            total_tokens=total_tokens,
            rtk_chars_saved=total_rtk_saved,
            latency_ms=latency_ms,
            tool_calls_count=len(tools_used),
            status=str(last_meta.get("status") or "SUCCESS"),
            error_code="PROVIDER_UNAVAILABLE" if last_meta.get("status") == "ERROR" else None,
            failover_used=bool(last_meta.get("failover_used", False)),
            language=language,
        )

        yield _format_sse(
            "done",
            {
                "conversationId": conv_id,
                "role": principal.role,
                "reply": final_reply,
                "toolsUsed": tools_used,
                "pendingAction": public_pending,
                "stateChanged": state_changed,
                "links": safe_links,
                "cards": cards,
                "usage": {
                    "provider": str(last_meta.get("provider") or config.primary_provider),
                    "model": str(last_meta.get("model") or config.active_primary_model),
                    "promptTokens": total_prompt_tokens,
                    "completionTokens": total_completion_tokens,
                    "totalTokens": total_tokens,
                    "latencyMs": latency_ms,
                },
            },
        )
