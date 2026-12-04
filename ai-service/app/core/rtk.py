"""9Router RTK (Reduction Token Killer) compressor and PostgreSQL rtk_stats persistence."""

import json
import logging
import re
from typing import Any

from app.core.db import get_db_connection

logger = logging.getLogger("app.core.rtk")

_JSON_PARSE_FAILED = object()


class RtkCompressor:
    """Semantic-preserving compressor for tool payloads and repetitive logs."""

    ANSI_REGEX = re.compile(r"(?:\x1B[@-Z\\-_]|[\x80-\x9A\x9C-\x9F]|(?:\x1B\[|\x9B)[0-?]*[ -/]*[@-~])")
    TABLE_GAP_REGEX = re.compile(r"[ \t]{3,}")
    DIVIDER_REGEX = re.compile(r"([-=─═*~#_])\1{5,}")
    MULTI_NEWLINE_REGEX = re.compile(r"\n{3,}")
    TIMESTAMP_VERBOSE_REGEX = re.compile(
        r"\b(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2})\.\d+(Z|[+-]\d{2}:\d{2}|)\b"
    )
    ZERO_WIDTH_REGEX = re.compile(r"[\u200b\u200c\u200d\ufeff\u200e\u200f]")
    LONG_HASH_REGEX = re.compile(r"\b([a-f0-9]{10})[a-f0-9]{22,50}([a-f0-9]{4})\b", re.IGNORECASE)

    def __init__(self) -> None:
        self.total_chars_saved: int = 0
        self.total_compressions: int = 0
        self.total_scanned_requests: int = 0
        self._pending_chars_saved: int = 0
        self._pending_compressions: int = 0

    def load(self, chars_saved: int, compressions: int) -> None:
        self.total_chars_saved = max(0, int(chars_saved))
        self.total_compressions = max(0, int(compressions))
        self._pending_chars_saved = 0
        self._pending_compressions = 0

    def consume_pending_delta(self) -> tuple[int, int]:
        delta = (self._pending_chars_saved, self._pending_compressions)
        self._pending_chars_saved = 0
        self._pending_compressions = 0
        return delta

    def restore_pending_delta(self, chars_saved: int, compressions: int) -> None:
        self._pending_chars_saved += max(0, chars_saved)
        self._pending_compressions += max(0, compressions)

    @staticmethod
    def estimate_tokens(text: str) -> int:
        if not text:
            return 0
        non_ascii = sum(1 for ch in text if ord(ch) > 127)
        ascii_chars = len(text) - non_ascii
        return max(1, int((non_ascii / 2.0) + (ascii_chars / 3.8)))

    def _clean_text_tokens(self, text: str) -> str:
        cleaned = self.ANSI_REGEX.sub("", text)
        cleaned = self.ZERO_WIDTH_REGEX.sub("", cleaned)
        cleaned = self.TIMESTAMP_VERBOSE_REGEX.sub(r"\1\2", cleaned)
        cleaned = self.DIVIDER_REGEX.sub(r"\1\1\1\1\1\1", cleaned)
        return self.LONG_HASH_REGEX.sub(r"\1...\2", cleaned)

    def _clean_json_node(self, node: Any, *, max_str_len: int | None = None) -> Any:
        if isinstance(node, str):
            cleaned = self._clean_text_tokens(node)
            if max_str_len is not None and len(cleaned) > max_str_len:
                return cleaned[: max(1, max_str_len - 3)].rstrip() + "..."
            return cleaned
        if isinstance(node, list):
            return [self._clean_json_node(item, max_str_len=max_str_len) for item in node]
        if isinstance(node, dict):
            return {k: self._clean_json_node(v, max_str_len=max_str_len) for k, v in node.items()}
        return node

    @staticmethod
    def _dump_json(obj: Any) -> str:
        return json.dumps(obj, separators=(",", ":"), ensure_ascii=False)

    @staticmethod
    def _parse_json_container(text: str) -> Any:
        stripped = text.strip()
        if (stripped.startswith("{") and stripped.endswith("}")) or (
            stripped.startswith("[") and stripped.endswith("]")
        ):
            try:
                parsed = json.loads(stripped)
                if isinstance(parsed, (dict, list)):
                    return parsed
            except (ValueError, TypeError):
                pass
        return _JSON_PARSE_FAILED

    def _compact_json_within_budget(self, parsed: dict[str, Any] | list[Any], max_chars: int) -> str:
        # Clean leaf strings structurally so JSON syntax is never mid-sliced.
        cleaned_obj = self._clean_json_node(parsed)
        dumped = self._dump_json(cleaned_obj)
        if len(dumped) <= max_chars:
            return dumped

        if isinstance(cleaned_obj, dict):
            list_counts: dict[str, int] = {
                k: len(v) for k, v in cleaned_obj.items() if isinstance(v, list) and len(v) > 0
            }
            while len(dumped) > max_chars:
                shrinkable = [
                    (k, len(cleaned_obj[k]))
                    for k in list_counts
                    if isinstance(cleaned_obj.get(k), list) and len(cleaned_obj[k]) > 1
                ]
                if not shrinkable:
                    break
                target_key, _ = max(shrinkable, key=lambda pair: pair[1])
                cleaned_obj[target_key].pop()
                cleaned_obj[f"_{target_key}TotalCount"] = list_counts[target_key]
                cleaned_obj[f"_{target_key}OmittedCount"] = list_counts[target_key] - len(
                    cleaned_obj[target_key]
                )
                dumped = self._dump_json(cleaned_obj)

            for str_limit in (240, 120, 64):
                if len(dumped) <= max_chars:
                    break
                cleaned_obj = self._clean_json_node(cleaned_obj, max_str_len=str_limit)
                dumped = self._dump_json(cleaned_obj)

            # Drop remaining list items to empty only if a single oversized element still exceeds max_chars.
            if len(dumped) > max_chars:
                for k, orig_len in list_counts.items():
                    if isinstance(cleaned_obj.get(k), list) and cleaned_obj[k]:
                        cleaned_obj[k] = []
                        cleaned_obj[f"_{k}TotalCount"] = orig_len
                        cleaned_obj[f"_{k}OmittedCount"] = orig_len
                dumped = self._dump_json(cleaned_obj)

            if len(dumped) > max_chars:
                summary_obj: dict[str, Any] = {"_rtkTruncated": True}
                for k, v in cleaned_obj.items():
                    if isinstance(v, (int, float, bool)) or v is None:
                        candidate = {**summary_obj, k: v}
                        if len(self._dump_json(candidate)) <= max_chars:
                            summary_obj = candidate
                dumped = self._dump_json(summary_obj)
                if len(dumped) > max_chars:
                    return "{}"
            return dumped

        # Top-level JSON list
        orig_len = len(cleaned_obj)
        while len(cleaned_obj) > 1 and len(dumped) > max_chars:
            cleaned_obj.pop()
            dumped = self._dump_json(cleaned_obj)
        for str_limit in (240, 120, 64):
            if len(dumped) <= max_chars:
                break
            cleaned_obj = self._clean_json_node(cleaned_obj, max_str_len=str_limit)
            dumped = self._dump_json(cleaned_obj)
        if len(dumped) > max_chars:
            fallback_obj = {"_rtkTruncated": True, "totalItems": orig_len}
            fallback_dump = self._dump_json(fallback_obj)
            return fallback_dump if len(fallback_dump) <= max_chars else "[]"
        return dumped

    def compress(self, text: str, max_chars: int = 2500, max_lines: int = 35) -> str:
        if not text or not isinstance(text, str):
            return text or ""

        orig_len = len(text)
        self.total_scanned_requests += 1

        parsed_json = self._parse_json_container(self.ANSI_REGEX.sub("", text))
        if parsed_json is not _JSON_PARSE_FAILED:
            cleaned = self._compact_json_within_budget(parsed_json, max_chars)
        else:
            cleaned = self._clean_text_tokens(text)

            raw_lines = cleaned.splitlines()
            lines: list[str] = []
            for raw_line in raw_lines:
                line = raw_line.rstrip()
                if not line:
                    lines.append("")
                    continue
                lines.append(self.TABLE_GAP_REGEX.sub("  ", line))

            if len(lines) > 5:
                deduped: list[str] = []
                repeat_count = 1
                prev_line: str | None = None
                for line in lines:
                    if line == prev_line and line.strip():
                        repeat_count += 1
                    else:
                        if repeat_count > 1:
                            deduped.append(f"  -> [Repeated {repeat_count - 1} similar lines]")
                            repeat_count = 1
                        deduped.append(line)
                        prev_line = line
                if repeat_count > 1:
                    deduped.append(f"  -> [Repeated {repeat_count - 1} similar lines]")
                lines = deduped

            if len(lines) > max_lines:
                header_count = min(3, len(lines))
                headers = lines[:header_count]
                remaining_slots = max_lines - header_count - 1
                if remaining_slots > 4:
                    head_take = remaining_slots - 2
                    tail_take = 2
                    head_sample = lines[header_count : header_count + head_take]
                    tail_sample = lines[-tail_take:]
                    omitted = len(lines) - (header_count + head_take + tail_take)
                    lines = (
                        headers
                        + head_sample
                        + [f"[... {omitted} lines omitted by 9Router RTK ...]"]
                        + tail_sample
                    )
                else:
                    sample = lines[header_count : header_count + max(1, remaining_slots)]
                    omitted = len(lines) - (header_count + len(sample))
                    lines = headers + sample + [f"[... {omitted} lines omitted by 9Router RTK ...]"]

            cleaned = "\n".join(lines)
            cleaned = self.MULTI_NEWLINE_REGEX.sub("\n\n", cleaned).strip()

            if len(cleaned) > max_chars:
                cleaned = cleaned[:max_chars].rstrip() + "\n[... truncated by 9Router RTK ...]"

        saved = max(0, orig_len - len(cleaned))
        if saved > 0:
            self.total_chars_saved += saved
            self.total_compressions += 1
            self._pending_chars_saved += saved
            self._pending_compressions += 1

        return cleaned

    @property
    def estimated_tokens_saved(self) -> int:
        return self.total_chars_saved // 3

    async def load_from_db(self) -> None:
        try:
            async with get_db_connection() as conn, conn.cursor() as cur:
                await cur.execute("SELECT total_chars_saved, total_compressions FROM rtk_stats WHERE id = 1")
                row = await cur.fetchone()
                if row:
                    self.load(int(row[0]), int(row[1]))
                    logger.info(
                        "[RTK] Restored stats: compressions=%d chars_saved=%d",
                        self.total_compressions,
                        self.total_chars_saved,
                    )
        except Exception as exc:
            logger.warning("[RTK] Could not load rtk_stats from DB (non-fatal): %s", exc)

    async def save_to_db(self) -> None:
        delta_chars, delta_compressions = self.consume_pending_delta()
        if delta_chars == 0 and delta_compressions == 0:
            return
        try:
            # Pool uses autocommit=True, so do not invoke conn.commit() redundantly
            async with get_db_connection() as conn, conn.cursor() as cur:
                await cur.execute(
                    """
                    INSERT INTO rtk_stats (id, total_chars_saved, total_compressions, updated_at)
                    VALUES (1, %s, %s, NOW())
                    ON CONFLICT (id) DO UPDATE SET
                        total_chars_saved  = rtk_stats.total_chars_saved + %s,
                        total_compressions = rtk_stats.total_compressions + %s,
                        updated_at         = NOW()
                    """,
                    (delta_chars, delta_compressions, delta_chars, delta_compressions),
                )
        except Exception as exc:
            self.restore_pending_delta(delta_chars, delta_compressions)
            logger.warning("[RTK] Failed to persist rtk_stats delta: %s", exc)
