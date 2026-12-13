"""Strict 4-role RBAC tools, Gorilla RAT dynamic scoping, and backend execution."""

import asyncio
import copy
import logging
import re
import unicodedata
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, NoReturn
from zoneinfo import ZoneInfo

from app.agent.cards import is_safe_ai_link
from app.config import settings
from app.core.errors import ApiProblemError, localized_error_text
from app.core.security import AiPrincipal
from app.services.backend_client import (
    BackendApiError,
    BackendClient,
    backend_client,
    is_valid_student_code,
    parse_canonical_hold_qr,
)
from app.services.config_service import config_service
from app.services.usage_service import get_usage_analytics

logger = logging.getLogger("app.agent.tools")

# ── Role Tool Inventories (Enforced in schema filtering AND before execution) ─

PUBLIC_READ_TOOLS = frozenset(
    {
        "get_current_shift",
        "list_buildings",
        "search_rooms",
        "get_floor_map",
        "get_room_map",
        "list_counters",
    }
)

STUDENT_READ_TOOLS = frozenset(
    {
        "get_my_active_desk",
        "get_my_lending_status",
    }
)

STUDENT_TIER_A_MUTATIONS = frozenset(
    {
        "create_hold_5m",
        "check_in_desk",
        "extend_loan",
    }
)

STUDENT_TIER_B_MUTATIONS = frozenset(
    {
        "cancel_hold",
        "leave_desk",
        "report_desk_issue",
    }
)

STUDENT_MUTATION_TOOLS = STUDENT_TIER_A_MUTATIONS | STUDENT_TIER_B_MUTATIONS

STAFF_READ_TOOLS = frozenset(
    {
        "list_counter_loans",
        "list_counter_holds",
        "lookup_student_lending",
    }
)

STAFF_MUTATION_TOOLS = frozenset(
    {
        "staff_checkout",
        "staff_return",
        "staff_swap",
        "staff_restock",
    }
)

ADMIN_READ_TOOLS = frozenset(
    {
        "get_admin_overview",
        "list_admin_buildings",
        "list_admin_reports",
        "get_ai_router_status",
        "get_ai_usage_summary",
    }
)

ADMIN_MUTATION_TOOLS = frozenset(
    {
        "triage_admin_report",
        "toggle_admin_building",
    }
)

ALL_MUTATION_TOOLS = STUDENT_MUTATION_TOOLS | STAFF_MUTATION_TOOLS | ADMIN_MUTATION_TOOLS

ROLE_TOOL_ALLOWLIST: dict[str, frozenset[str]] = {
    "ANONYMOUS": PUBLIC_READ_TOOLS,
    "ROLE_STUDENT": PUBLIC_READ_TOOLS | STUDENT_READ_TOOLS | STUDENT_MUTATION_TOOLS,
    "ROLE_STAFF": PUBLIC_READ_TOOLS | STAFF_READ_TOOLS | STAFF_MUTATION_TOOLS,
    "ROLE_ADMIN": PUBLIC_READ_TOOLS | STAFF_READ_TOOLS | ADMIN_READ_TOOLS | ADMIN_MUTATION_TOOLS,
}

# ── OpenAI Tool JSON Schemas ──────────────────────────────────────────────────

TOOL_DEFINITIONS: dict[str, dict[str, Any]] = {
    "get_current_shift": {
        "type": "function",
        "function": {
            "name": "get_current_shift",
            "description": (
                "Get current active HUST class shift (CA_1..CA_4 or SELF_STUDY) and full shift schedule."
            ),
            "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
        },
    },
    "list_buildings": {
        "type": "function",
        "function": {
            "name": "list_buildings",
            "description": (
                "List all 14 HUST buildings with PowerLink activation status, viewOnly flag, "
                "floorFunctions (with hasVerifiedRooms), free outlet port counts, and nearby counter counts."
            ),
            "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
        },
    },
    "search_rooms": {
        "type": "function",
        "function": {
            "name": "search_rooms",
            "description": (
                "Search study/lecture rooms across all 14 HUST buildings with live free outlet counts, "
                "viewOnly status, excludedViewOnlyCount, and contextualGuidance for view-only landmarks."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "buildingCode": {
                        "type": "string",
                        "description": "Building code e.g. D9, TC, D4, TQB, C1, C7, D3-5, B1.",
                    },
                    "shiftCode": {
                        "type": "string",
                        "enum": ["CA_1", "CA_2", "CA_3", "CA_4", "SELF_STUDY"],
                    },
                    "onlyAvailable": {"type": "boolean"},
                    "minFreePorts": {
                        "type": "integer",
                        "minimum": 1,
                        "maximum": 10,
                        "description": (
                            "Minimum free ports on a single desk (1-4). Omit or use 1 unless the user "
                            "explicitly asks for a specific port count."
                        ),
                    },
                    "outletType": {"type": "string", "enum": ["TWO_PIN", "THREE_PIN", "USB_C"]},
                    "query": {
                        "type": "string",
                        "description": (
                            "Optional room code (e.g. D9-306, D3-5-201, C7-614M, B1-HOI-TRUONG) or "
                            "landmark code (C7). Do NOT pass descriptive adjectives like 'quiet'."
                        ),
                    },
                },
            },
        },
    },
    "get_floor_map": {
        "type": "function",
        "function": {
            "name": "get_floor_map",
            "description": (
                "Inspect a specific building floor across all 14 HUST buildings, including floor "
                "function metadata, hasVerifiedRooms, viewOnly status, rooms, and contextualGuidance."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "buildingCode": {
                        "type": "string",
                        "description": "Building code e.g. D9, TQB, C7, D3-5, B1.",
                    },
                    "floorNumber": {
                        "type": "integer",
                        "minimum": 1,
                        "maximum": 30,
                        "description": "1-based floor number within the building.",
                    },
                    "shiftCode": {
                        "type": "string",
                        "enum": ["CA_1", "CA_2", "CA_3", "CA_4", "SELF_STUDY"],
                    },
                },
                "required": ["buildingCode", "floorNumber"],
            },
        },
    },
    "get_room_map": {
        "type": "function",
        "function": {
            "name": "get_room_map",
            "description": (
                "Inspect room details, viewOnly flag, contextualGuidance, and desk-by-desk outlet "
                "layout (WALL_OUTLET/WINDOW_OUTLET/CENTER_NO_OUTLET) for any verified HUST room."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "roomCode": {
                        "type": "string",
                        "description": (
                            "Room code e.g. D9-306, TQB-401, D3-5-201, D3,5-201, C7-614M, B1-HOI-TRUONG."
                        ),
                    },
                    "shiftCode": {
                        "type": "string",
                        "enum": ["CA_1", "CA_2", "CA_3", "CA_4", "SELF_STUDY"],
                    },
                },
                "required": ["roomCode"],
            },
        },
    },
    "list_counters": {
        "type": "function",
        "function": {
            "name": "list_counters",
            "description": (
                "List 100W laptop power-bank lending counters, available batteries, "
                "extension cords, and nearest fallback counters."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "buildingCode": {
                        "type": "string",
                        "description": "Optional building code e.g. D9, TC, D4, TQB.",
                    },
                },
            },
        },
    },
    "get_my_active_desk": {
        "type": "function",
        "function": {
            "name": "get_my_active_desk",
            "description": "Get the signed-in student's currently checked-in desk session (or null if none).",
            "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
        },
    },
    "get_my_lending_status": {
        "type": "function",
        "function": {
            "name": "get_my_lending_status",
            "description": (
                "Get the signed-in student's active 5-minute hold, "
                "active 100W battery loan, and recent lending history."
            ),
            "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
        },
    },
    "create_hold_5m": {
        "type": "function",
        "function": {
            "name": "create_hold_5m",
            "description": (
                "Place a 5-minute Quick Hold ('giu pin' / 'giữ pin') for a 100W laptop power bank "
                "at a lending counter. Call immediately to emit a confirmation card when the student "
                "asks to hold/reserve a battery and stock > 0 (default needExtensionCord=false if omitted)."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "counterId": {"type": "integer", "minimum": 1},
                    "counterCode": {"type": "string", "description": "Counter code e.g. D9-T1, TQB-T3."},
                    "buildingCode": {"type": "string", "description": "Building code e.g. D9, TC, D4, TQB."},
                    "needExtensionCord": {"type": "boolean", "default": False},
                    "laptopBatteryPercent": {"type": "integer", "minimum": 0, "maximum": 100},
                    "requestedLoanMinutes": {
                        "type": "integer",
                        "minimum": 30,
                        "maximum": 480,
                        "description": (
                            "Optional requested loan duration in minutes (multiple of 30, default presets "
                            "30, 60, 90, 120 up to configured max; defaults to 120 when omitted)."
                        ),
                    },
                },
            },
        },
    },
    "cancel_hold": {
        "type": "function",
        "function": {
            "name": "cancel_hold",
            "description": (
                "Cancel the student's active 5-minute power-bank hold ('huy giu pin' / 'hủy hold'). "
                "Call immediately when the student asks to cancel an active HELD hold "
                "to emit a confirmation card."
            ),
            "parameters": {
                "type": "object",
                "properties": {"holdId": {"type": "integer", "minimum": 1}},
            },
        },
    },
    "check_in_desk": {
        "type": "function",
        "function": {
            "name": "check_in_desk",
            "description": "Check the student into a specific study desk/outlet seat.",
            "parameters": {
                "type": "object",
                "properties": {
                    "deskId": {"type": "integer", "minimum": 1},
                    "roomCode": {"type": "string", "description": "Room code e.g. D9-306."},
                    "deskCode": {"type": "string", "description": "Desk code e.g. D1, A2."},
                    "shiftCode": {
                        "type": "string",
                        "enum": ["CA_1", "CA_2", "CA_3", "CA_4", "SELF_STUDY"],
                    },
                    "portCount": {"type": "integer", "minimum": 1, "maximum": 4, "default": 1},
                },
            },
        },
    },
    "leave_desk": {
        "type": "function",
        "function": {
            "name": "leave_desk",
            "description": (
                "Check out / leave the student's active desk seat ('roi cho' / 'rời chỗ' / 'roi ban') "
                "so others can use the outlet. Call immediately when the student has an active desk session "
                "to emit a confirmation card."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "deskId": {"type": "integer", "minimum": 1},
                    "sessionId": {"type": "integer", "minimum": 1},
                },
            },
        },
    },
    "extend_loan": {
        "type": "function",
        "function": {
            "name": "extend_loan",
            "description": (
                "Extend ('gia han' / 'gia hạn') the student's active 100W power-bank loan by 30 or "
                "60 minutes. Extension is only allowed within the final 5 minutes before dueAt; call "
                "when an eligible ACTIVE loan is within the extension window to emit a confirmation card."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "loanId": {"type": "integer", "minimum": 1},
                    "extendMinutes": {"type": "integer", "enum": [30, 60]},
                },
                "required": ["extendMinutes"],
            },
        },
    },
    "report_desk_issue": {
        "type": "function",
        "function": {
            "name": "report_desk_issue",
            "description": (
                "Submit a crowd-sourced desk outlet status report (AVAILABLE, IN_USE, MAINTENANCE)."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "deskId": {"type": "integer", "minimum": 1},
                    "roomCode": {"type": "string"},
                    "deskCode": {"type": "string"},
                    "reportedStatus": {"type": "string", "enum": ["AVAILABLE", "IN_USE", "MAINTENANCE"]},
                    "note": {"type": "string", "maxLength": 500},
                },
                "required": ["reportedStatus"],
            },
        },
    },
    "list_counter_loans": {
        "type": "function",
        "function": {
            "name": "list_counter_loans",
            "description": (
                "Staff/Admin: list power-bank loans filtered by counterId, counterCode, "
                "status (ACTIVE/OVERDUE/RETURNED), or studentCode."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "counterId": {"type": "integer", "minimum": 1},
                    "counterCode": {"type": "string"},
                    "status": {
                        "type": "array",
                        "items": {"type": "string", "enum": ["ACTIVE", "OVERDUE", "RETURNED"]},
                    },
                    "studentCode": {"type": "string"},
                },
            },
        },
    },
    "list_counter_holds": {
        "type": "function",
        "function": {
            "name": "list_counter_holds",
            "description": (
                "Staff/Admin: list pending 5-minute battery holds filtered by counterId, counterCode, "
                "studentCode, or status (default HELD)."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "counterId": {"type": "integer", "minimum": 1},
                    "counterCode": {"type": "string"},
                    "studentCode": {"type": "string"},
                    "status": {
                        "type": "string",
                        "enum": ["HELD", "CONVERTED", "EXPIRED", "CANCELLED"],
                    },
                },
            },
        },
    },
    "lookup_student_lending": {
        "type": "function",
        "function": {
            "name": "lookup_student_lending",
            "description": (
                "Staff/Admin: look up a student's active holds (at the scoped counter) and active/overdue "
                "or cross-counter loans by exact studentCode or full student-bound hold QR URI in loanQr "
                "(powerlink://hold/PL-0004/20235768 ONLY; NOT bare PL-xxxx pickup codes or legacy "
                "powerlink:hold:* payloads)."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "studentCode": {
                        "type": "string",
                        "description": (
                            "Exact HUST student code (e.g. 20235768). "
                            "Provide either studentCode or loanQr, never both."
                        ),
                    },
                    "loanQr": {
                        "type": "string",
                        "maxLength": 160,
                        "description": (
                            "Full student-bound hold QR URI ONLY (e.g. powerlink://hold/PL-0004/20235768). "
                            "Does NOT accept bare PL-xxxx pickup codes or legacy powerlink:hold:* formats."
                        ),
                    },
                    "counterId": {"type": "integer", "minimum": 1},
                    "counterCode": {"type": "string"},
                },
            },
        },
    },
    "staff_checkout": {
        "type": "function",
        "function": {
            "name": "staff_checkout",
            "description": (
                "Staff/Admin: prepare checkout of a 100W battery (and optional cord) "
                "to a student via studentCode or PL-xxxx pickup code."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "studentCodeOrQr": {"type": "string"},
                    "counterId": {"type": "integer", "minimum": 1},
                    "counterCode": {"type": "string"},
                    "holdId": {"type": "integer", "minimum": 1},
                    "needExtensionCord": {"type": "boolean"},
                    "requestedLoanMinutes": {
                        "type": "integer",
                        "minimum": 30,
                        "maximum": 480,
                        "description": (
                            "Optional loan duration in minutes (multiple of 30, default presets "
                            "30, 60, 90, 120 up to configured max)."
                        ),
                    },
                },
                "required": ["studentCodeOrQr"],
            },
        },
    },
    "staff_return": {
        "type": "function",
        "function": {
            "name": "staff_return",
            "description": "Staff/Admin: prepare return of a loaned 100W battery at a counter.",
            "parameters": {
                "type": "object",
                "properties": {
                    "loanId": {"type": "integer", "minimum": 1},
                    "counterId": {"type": "integer", "minimum": 1},
                    "counterCode": {"type": "string"},
                    "conditionNote": {"type": "string", "maxLength": 500},
                },
                "required": ["loanId"],
            },
        },
    },
    "staff_swap": {
        "type": "function",
        "function": {
            "name": "staff_swap",
            "description": (
                "Staff/Admin: prepare swapping a student's battery unit for a freshly charged unit."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "loanId": {"type": "integer", "minimum": 1},
                    "counterId": {"type": "integer", "minimum": 1},
                    "counterCode": {"type": "string"},
                },
                "required": ["loanId"],
            },
        },
    },
    "staff_restock": {
        "type": "function",
        "function": {
            "name": "staff_restock",
            "description": "Staff/Admin: prepare restocking batteries or extension cords at a counter.",
            "parameters": {
                "type": "object",
                "properties": {
                    "counterId": {"type": "integer", "minimum": 1},
                    "counterCode": {"type": "string"},
                    "addedBatteries": {"type": "integer", "minimum": 0, "maximum": 500},
                    "addedExtensionCords": {"type": "integer", "minimum": 0, "maximum": 500},
                },
            },
        },
    },
    "get_admin_overview": {
        "type": "function",
        "function": {
            "name": "get_admin_overview",
            "description": (
                "Admin: get real-time campus-wide summary of buildings, desks, holds, "
                "loans, open reports, and counter inventory."
            ),
            "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
        },
    },
    "list_admin_buildings": {
        "type": "function",
        "function": {
            "name": "list_admin_buildings",
            "description": "Admin: list all campus buildings and their PowerLink activation status.",
            "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
        },
    },
    "list_admin_reports": {
        "type": "function",
        "function": {
            "name": "list_admin_reports",
            "description": "Admin: list desk outlet issue reports (OPEN, RESOLVED, or DISMISSED).",
            "parameters": {
                "type": "object",
                "properties": {
                    "status": {"type": "string", "enum": ["OPEN", "RESOLVED", "DISMISSED"]},
                },
            },
        },
    },
    "get_ai_router_status": {
        "type": "function",
        "function": {
            "name": "get_ai_router_status",
            "description": (
                "Admin: inspect 9Router provider tiers, active/cooldown key counts, "
                "and RTK compression stats."
            ),
            "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
        },
    },
    "get_ai_usage_summary": {
        "type": "function",
        "function": {
            "name": "get_ai_usage_summary",
            "description": "Admin: retrieve AI token usage analytics and failover rates for 24h, 7d, or 30d.",
            "parameters": {
                "type": "object",
                "properties": {"range": {"type": "string", "enum": ["24h", "7d", "30d"], "default": "24h"}},
            },
        },
    },
    "triage_admin_report": {
        "type": "function",
        "function": {
            "name": "triage_admin_report",
            "description": (
                "Admin: prepare triaging a desk issue report (RESOLVED or DISMISSED) "
                "with optional desk status update."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "reportId": {"type": "integer", "minimum": 1},
                    "status": {"type": "string", "enum": ["RESOLVED", "DISMISSED"]},
                    "deskStatusAction": {
                        "type": "string",
                        "enum": ["KEEP", "SET_AVAILABLE", "SET_MAINTENANCE"],
                    },
                    "resolutionNote": {"type": "string", "maxLength": 500},
                },
                "required": ["reportId", "status"],
            },
        },
    },
    "toggle_admin_building": {
        "type": "function",
        "function": {
            "name": "toggle_admin_building",
            "description": "Admin: prepare enabling or disabling PowerLink on a HUST building.",
            "parameters": {
                "type": "object",
                "properties": {
                    "buildingCode": {"type": "string"},
                    "powerLinkEnabled": {"type": "boolean"},
                },
                "required": ["buildingCode", "powerLinkEnabled"],
            },
        },
    },
}

# ── Gorilla RAT Dynamic Tool Scoping ──────────────────────────────────────────


def _fold_vi_for_match(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text.replace("đ", "d").replace("Đ", "D"))
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch)).lower()


_KW_DESK = re.compile(
    r"(phong|room|ban|desk|cho ngoi|o cam|outlet|usb|cong|check.?in|roi cho|roi ban|leave|"
    r"bao hong|report|sua|yen tinh|quiet|roommap|tang|floor|hoi truong|"
    r"d9-|tqb-|tc-|d4-|c1-|c2-|c7-|d3-|d3,5-|d5-|d6-|d7-|d8-|b1-|部屋|コンセント)",
    re.IGNORECASE,
)
_KW_LENDING = re.compile(
    r"(pin|battery|sac|100w|quay|counter|muon|lend|loan|hold|dat truoc|giu pin|giu cho|"
    r"huy giu|huy hold|gia han|extend|huy|cancel|day noi|extension|cord|gaming|180w|バッテリー|借り)",
    re.IGNORECASE,
)
_KW_SHIFT_BLDG = re.compile(
    r"(ca hoc|shift|may gio|building|toa|campus|tang|floor|c1|c2|c7|d3-5|d3,5|d3|d5|d6|d7|d8|b1|"
    r"d9|d4|tc|tqb|キャンパス|時限)",
    re.IGNORECASE,
)
_KW_STAFF = re.compile(
    r"(checkout|tra pin|return|doi pin|swap|restock|bo sung|sinh vien|mssv|"
    r"pl-|qr|loan|hold|giu pin|giu cho|cho nhan|quay|danh sach|lookup|kiem tra|overdue|qua han)",
    re.IGNORECASE,
)
_KW_ADMIN = re.compile(
    r"(admin|tong quan|overview|report|bao cao|toa nha|building|bat|tat|"
    r"router|9router|key|token|usage|bieu do|rtk|triage)",
    re.IGNORECASE,
)

MAX_SCOPED_TOOLS = 8


def resolve_scoped_tools(
    *,
    role: str,
    query: str,
    ui_context: dict[str, str | None] | None = None,
    used_tools: list[str] | None = None,
    student_auto_tools_enabled: bool = True,
) -> list[dict[str, Any]]:
    """Gorilla RAT dynamic scoping: select 4-8 relevant tools strictly inside role allowlist."""
    allowed = ROLE_TOOL_ALLOWLIST.get(role, PUBLIC_READ_TOOLS)
    if role == "ROLE_STUDENT" and not student_auto_tools_enabled:
        allowed = allowed - STUDENT_MUTATION_TOOLS
    selected: list[str] = []

    def _add(*names: str) -> None:
        for name in names:
            if name in allowed and name not in selected and len(selected) < MAX_SCOPED_TOOLS:
                selected.append(name)

    ctx = ui_context or {}
    has_room_ctx = bool(ctx.get("roomCode"))
    has_building_ctx = bool(ctx.get("buildingCode"))
    route = (ctx.get("currentRoute") or "").lower()
    folded_query = _fold_vi_for_match(query)

    query_desk_kw = bool(_KW_DESK.search(folded_query))
    query_lending_kw = bool(_KW_LENDING.search(folded_query))
    has_desk_kw = query_desk_kw or (not query_lending_kw and has_room_ctx)
    has_lending_kw = query_lending_kw or (not query_desk_kw and "/lending" in route)
    has_shift_kw = bool(_KW_SHIFT_BLDG.search(folded_query)) or has_building_ctx

    if role == "ANONYMOUS":
        _add(
            "search_rooms",
            "get_floor_map",
            "get_room_map",
            "list_counters",
            "list_buildings",
            "get_current_shift",
        )
    elif role == "ROLE_STUDENT":
        if has_lending_kw and not has_desk_kw:
            _add(
                "get_my_lending_status",
                "list_counters",
                "create_hold_5m",
                "extend_loan",
                "cancel_hold",
                "list_buildings",
            )
        elif has_desk_kw and not has_lending_kw:
            _add(
                "search_rooms",
                "get_room_map",
                "get_floor_map",
                "list_buildings",
                "get_my_active_desk",
                "check_in_desk",
                "leave_desk",
                "report_desk_issue",
            )
        else:
            # Combined or general student intent: prioritize explicit secondary action keywords
            if re.search(r"(roi cho|roi ban|leave)", folded_query):
                _add("leave_desk")
            if re.search(r"(huy|cancel)", folded_query):
                _add("cancel_hold")
            if re.search(r"(gia han|extend)", folded_query):
                _add("extend_loan")
            if re.search(r"(bao hong|report)", folded_query):
                _add("report_desk_issue")
            _add(
                "get_my_lending_status",
                "get_my_active_desk",
                "search_rooms",
                "get_room_map",
                "list_counters",
                "create_hold_5m",
                "check_in_desk",
                "get_floor_map",
            )
            if has_shift_kw and "list_buildings" not in selected:
                _add("list_buildings")
    elif role == "ROLE_STAFF":
        if _KW_STAFF.search(folded_query) or "/staff" in route:
            _add(
                "lookup_student_lending",
                "list_counter_loans",
                "list_counter_holds",
                "list_counters",
                "staff_checkout",
                "staff_return",
                "staff_swap",
                "staff_restock",
            )
        else:
            _add(
                "list_counters",
                "list_counter_loans",
                "list_counter_holds",
                "lookup_student_lending",
                "search_rooms",
                "get_room_map",
                "get_current_shift",
            )
    elif role == "ROLE_ADMIN":
        if _KW_ADMIN.search(folded_query) or "/admin" in route:
            _add(
                "get_admin_overview",
                "list_admin_reports",
                "get_ai_router_status",
                "get_ai_usage_summary",
                "list_admin_buildings",
                "triage_admin_report",
                "toggle_admin_building",
                "list_counters",
            )
        else:
            _add(
                "get_admin_overview",
                "list_counters",
                "search_rooms",
                "list_counter_loans",
                "list_counter_holds",
                "list_admin_reports",
                "get_ai_router_status",
                "get_current_shift",
            )

    for prev in used_tools or []:
        if prev in allowed and prev not in selected and len(selected) < MAX_SCOPED_TOOLS:
            selected.append(prev)

    out_defs: list[dict[str, Any]] = []
    for name in selected:
        tool_def = TOOL_DEFINITIONS.get(name)
        if not tool_def:
            continue
        if name == "staff_restock":
            cloned = copy.deepcopy(tool_def)
            props = cloned["function"]["parameters"]["properties"]
            max_delta = _max_restock_delta()
            props["addedBatteries"]["maximum"] = max_delta
            props["addedExtensionCords"]["maximum"] = max_delta
            out_defs.append(cloned)
        else:
            out_defs.append(tool_def)
    return out_defs


# ── Tool Execution & 2-Tier Autonomy ──────────────────────────────────────────


@dataclass(slots=True)
class ToolOutcome:
    output: dict[str, Any]
    pending_action_spec: dict[str, Any] | None = None
    state_changed: list[str] | None = None
    links: list[dict[str, str]] | None = None
    is_error: bool = False


def _state_changed_for_tool(tool_name: str) -> list[str]:
    if tool_name in {
        "create_hold_5m",
        "cancel_hold",
        "extend_loan",
        "staff_checkout",
        "staff_return",
        "staff_swap",
        "staff_restock",
    }:
        return ["lending"]
    if tool_name in {"check_in_desk", "leave_desk", "report_desk_issue", "triage_admin_report"}:
        return ["desk", "rooms"]
    if tool_name == "toggle_admin_building":
        return ["buildings", "rooms"]
    return []


def extract_building_code_from_room(room_code: str) -> str:
    """Extract canonical building code from roomCode without splitting D3-5-xxx into D3."""
    cleaned = room_code.strip().upper()
    if not cleaned:
        return ""
    if cleaned.startswith("D3-5-") or cleaned.startswith("D3,5-") or cleaned in ("D3-5", "D3,5"):
        return "D3-5"
    return cleaned.split("-", 1)[0] if "-" in cleaned else cleaned


def _dedupe_links(links: list[dict[str, str]]) -> list[dict[str, str]]:
    seen: set[str] = set()
    out: list[dict[str, str]] = []
    for item in links:
        to = str(item.get("to") or "").strip()
        if to and is_safe_ai_link(to) and to not in seen:
            seen.add(to)
            out.append({"label": str(item.get("label") or to), "to": to})
    return out


_TIMESTAMP_KEYS = frozenset(
    {
        "heldAt",
        "expiresAt",
        "checkedOutAt",
        "dueAt",
        "autoResetAt",
        "checkedInAt",
        "createdAt",
        "returnedAt",
    }
)


def _convert_iso_to_ict(value: str, ict_tz: ZoneInfo) -> str | None:
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            return None
        return parsed.astimezone(ict_tz).strftime("%Y-%m-%d %H:%M:%S %Z (%z)")
    except ValueError:
        return None


def _annotate_ict_node(node: Any, ict_tz: ZoneInfo) -> Any:
    if isinstance(node, list):
        return [_annotate_ict_node(item, ict_tz) for item in node]
    if isinstance(node, dict):
        out: dict[str, Any] = {}
        for k, v in node.items():
            out[k] = _annotate_ict_node(v, ict_tz)
            if k in _TIMESTAMP_KEYS and isinstance(v, str):
                ict_str = _convert_iso_to_ict(v, ict_tz)
                if ict_str:
                    out[f"{k}Ict"] = ict_str
        return out
    return node


def _annotate_ict_timestamps(payload: dict[str, Any]) -> dict[str, Any]:
    """Attach local ICT (+07) annotations alongside backend UTC timestamps to prevent timezone misreads."""
    ict_tz = ZoneInfo(settings.APP_TIMEZONE)
    annotated = _annotate_ict_node(payload, ict_tz)
    if isinstance(annotated, dict):
        annotated["currentIctTime"] = datetime.now(ict_tz).strftime("%Y-%m-%d %H:%M:%S %Z (%z)")
        return annotated
    return payload


_MAX_DESK_LOOKUP_ROOMS = 25
_DESK_LOOKUP_CONCURRENCY = 4


async def _resolve_counter(
    client: BackendClient,
    *,
    counter_id: Any,
    counter_code: Any,
    building_code: Any,
    language: str,
) -> tuple[dict[str, Any] | None, bool]:
    """Resolve counter DTO and whether selection was explicitly unambiguous."""
    counters = await client.list_counters(language=language)
    if not counters:
        return None, False

    parsed_counter_id = _parse_positive_int(counter_id)
    if parsed_counter_id is not None:
        for c in counters:
            if _parse_positive_int(c.get("id")) == parsed_counter_id:
                return c, True
        return None, False

    clean_counter_code = _parse_non_empty_str(counter_code)
    if clean_counter_code:
        target = clean_counter_code.upper()
        for c in counters:
            if str(c.get("code", "")).upper() == target:
                return c, True
        return None, False

    clean_building_code = _parse_non_empty_str(building_code)
    if clean_building_code:
        bldg = clean_building_code.upper()
        matches = [c for c in counters if str(c.get("buildingCode", "")).upper() == bldg]
        if len(matches) == 1:
            return matches[0], True
        if matches:
            matches.sort(
                key=lambda c: _parse_non_negative_int(c.get("availableBatteries")) or 0,
                reverse=True,
            )
            return matches[0], False
        return None, False

    available = [c for c in counters if (_parse_non_negative_int(c.get("availableBatteries")) or 0) > 0]
    if available:
        available.sort(
            key=lambda c: _parse_non_negative_int(c.get("availableBatteries")) or 0,
            reverse=True,
        )
        return available[0], False
    return counters[0], False


def _extract_room_codes(rooms_payload: Any) -> list[str]:
    room_list = (
        rooms_payload
        if isinstance(rooms_payload, list)
        else (rooms_payload.get("rooms") or [])
        if isinstance(rooms_payload, dict)
        else []
    )
    codes: list[str] = []
    for item in room_list:
        if not isinstance(item, dict):
            continue
        candidate = _parse_safe_code(item.get("code"))
        if candidate:
            codes.append(candidate.upper())
    return codes


async def _find_desk_across_rooms(
    client: BackendClient,
    *,
    desk_id: int,
    room_codes: list[str],
    checked_rooms: set[str],
    language: str,
) -> tuple[dict[str, Any] | None, str | None]:
    pending = [code for code in room_codes if code not in checked_rooms][:_MAX_DESK_LOOKUP_ROOMS]
    if not pending:
        return None, None

    sem = asyncio.Semaphore(_DESK_LOOKUP_CONCURRENCY)

    async def _fetch(code: str) -> tuple[str, dict[str, Any] | None]:
        async with sem:
            try:
                return code, await client.get_room_map(code, language=language)
            except BackendApiError:
                return code, None

    for start in range(0, len(pending), _DESK_LOOKUP_CONCURRENCY):
        batch = pending[start : start + _DESK_LOOKUP_CONCURRENCY]
        for code in batch:
            checked_rooms.add(code)
        results = await asyncio.gather(*[_fetch(code) for code in batch])
        for code, room_map in results:
            if not isinstance(room_map, dict):
                continue
            resolved_room = str((room_map.get("room") or {}).get("code") or code)
            for d in room_map.get("desks") or []:
                if _parse_positive_int(d.get("id")) == desk_id:
                    return d, resolved_room
    return None, None


async def _resolve_desk(
    client: BackendClient,
    *,
    desk_id: Any,
    room_code: Any,
    desk_code: Any,
    language: str,
    ui_context: dict[str, str | None] | None = None,
) -> tuple[dict[str, Any] | None, str | None, bool]:
    """Resolve desk DTO, roomCode, and whether desk was explicitly identified."""
    parsed_desk_id = _parse_positive_int(desk_id)
    clean_room_code = _parse_safe_code(room_code)
    clean_desk_code = _parse_non_empty_str(desk_code)

    if parsed_desk_id is not None and not clean_room_code:
        checked_rooms: set[str] = set()
        ctx_room = _parse_safe_code((ui_context or {}).get("roomCode"))
        if ctx_room:
            upper_ctx = ctx_room.upper()
            checked_rooms.add(upper_ctx)
            room_map = await client.get_room_map(upper_ctx, language=language)
            resolved_room = str((room_map.get("room") or {}).get("code") or upper_ctx)
            for d in room_map.get("desks") or []:
                if _parse_positive_int(d.get("id")) == parsed_desk_id:
                    return d, resolved_room, True

        if hasattr(client, "search_rooms"):
            avail_payload = await client.search_rooms(only_available=True, language=language)
            found, found_room = await _find_desk_across_rooms(
                client,
                desk_id=parsed_desk_id,
                room_codes=_extract_room_codes(avail_payload),
                checked_rooms=checked_rooms,
                language=language,
            )
            if found is not None:
                return found, found_room, True

            if len(checked_rooms) < _MAX_DESK_LOOKUP_ROOMS:
                all_payload = await client.search_rooms(language=language)
                found, found_room = await _find_desk_across_rooms(
                    client,
                    desk_id=parsed_desk_id,
                    room_codes=_extract_room_codes(all_payload),
                    checked_rooms=checked_rooms,
                    language=language,
                )
                if found is not None:
                    return found, found_room, True

        return None, None, True

    if clean_room_code:
        room_map = await client.get_room_map(clean_room_code.upper(), language=language)
        resolved_room = str((room_map.get("room") or {}).get("code") or clean_room_code.upper())
        desks = room_map.get("desks") or []
        if parsed_desk_id is not None:
            for d in desks:
                if _parse_positive_int(d.get("id")) == parsed_desk_id:
                    return d, resolved_room, True
            return None, resolved_room, True
        if clean_desk_code:
            target = clean_desk_code.upper()
            for d in desks:
                if str(d.get("deskCode", "")).upper() == target:
                    return d, resolved_room, True
            zone_matches = [d for d in desks if str(d.get("zoneType", "")).upper() == target]
            if zone_matches:
                available_zone = [
                    d
                    for d in zone_matches
                    if d.get("status") == "AVAILABLE"
                    and d.get("hasOutlet") is True
                    and (_parse_non_negative_int(d.get("freePorts")) or 0) > 0
                ]
                if available_zone:
                    available_zone.sort(
                        key=lambda d: _parse_non_negative_int(d.get("freePorts")) or 0,
                        reverse=True,
                    )
                    return available_zone[0], resolved_room, True
                return zone_matches[0], resolved_room, True
            return None, resolved_room, True
        # Only auto-pick an outlet desk when no explicit deskId/deskCode/zone was specified.
        candidates = [
            d
            for d in desks
            if d.get("status") == "AVAILABLE"
            and d.get("hasOutlet")
            and (_parse_non_negative_int(d.get("freePorts")) or 0) > 0
        ]
        if candidates:
            candidates.sort(
                key=lambda d: _parse_non_negative_int(d.get("freePorts")) or 0,
                reverse=True,
            )
            return candidates[0], resolved_room, False
    return None, clean_room_code, False


def _format_backend_error(exc: BackendApiError) -> dict[str, Any]:
    out: dict[str, Any] = {
        "error": True,
        "status": exc.status_code,
        "code": exc.code,
        "detail": exc.detail,
    }
    if exc.suggested_alternatives:
        out["suggestedAlternatives"] = exc.suggested_alternatives
    return out


async def execute_tool_call(
    *,
    tool_name: str,
    args: dict[str, Any],
    principal: AiPrincipal,
    language: str,
    student_auto_tools_enabled: bool,
    router_status_provider: Any = None,
    client: BackendClient | None = None,
    ui_context: dict[str, str | None] | None = None,
) -> ToolOutcome:
    """Execute read tools or handle 2-tier mutation tools strictly within RBAC."""
    bc = client or backend_client
    allowed = ROLE_TOOL_ALLOWLIST.get(principal.role, PUBLIC_READ_TOOLS)

    if tool_name not in allowed:
        return ToolOutcome(
            output={
                "error": True,
                "code": "FORBIDDEN_TOOL_SCOPE",
                "detail": f"Role {principal.role} is not permitted to invoke tool '{tool_name}'.",
            },
            is_error=True,
        )

    if tool_name in STUDENT_MUTATION_TOOLS and principal.must_set_password:
        return ToolOutcome(
            output={
                "error": True,
                "code": "FORBIDDEN_STUDENT_SCOPE",
                "detail": "Account must set a password before performing student lending or desk mutations.",
            },
            is_error=True,
        )

    if (
        principal.role == "ROLE_STUDENT"
        and tool_name in STUDENT_MUTATION_TOOLS
        and not student_auto_tools_enabled
    ):
        return ToolOutcome(
            output={
                "error": True,
                "code": "FORBIDDEN_STUDENT_SCOPE",
                "detail": "Autonomous student mutation tools are disabled by administrator.",
            },
            is_error=True,
        )

    raw_token = principal.raw_token or ""
    links: list[dict[str, str]] = []

    try:
        # ── Public Read Tools ─────────────────────────────────────────────────
        if tool_name == "get_current_shift":
            shift_data = await bc.get_current_shift(language=language)
            return ToolOutcome(output=shift_data)

        if tool_name == "list_buildings":
            buildings = await bc.list_buildings(language=language)
            return ToolOutcome(output={"buildings": buildings})

        if tool_name == "search_rooms":
            raw_bldg_code = args.get("buildingCode")
            bldg_code: str | None = None
            if raw_bldg_code is not None:
                bldg_code = _parse_safe_code(raw_bldg_code)
                if bldg_code is None:
                    return _validation_error_outcome("buildingCode contains invalid characters or format.")
            search_shift_code = args.get("shiftCode")
            if search_shift_code is not None and not isinstance(search_shift_code, str):
                return _validation_error_outcome("shiftCode must be a string.")
            only_avail = args.get("onlyAvailable")
            if only_avail is not None and not isinstance(only_avail, bool):
                return _validation_error_outcome("onlyAvailable must be a boolean.")
            raw_min_ports = args.get("minFreePorts")
            min_ports: int | None = None
            if raw_min_ports is not None:
                min_ports = _parse_positive_int(raw_min_ports)
                if min_ports is None or min_ports > 10:
                    return _validation_error_outcome("minFreePorts must be an integer between 1 and 10.")
            outlet_type = args.get("outletType")
            if outlet_type is not None and not isinstance(outlet_type, str):
                return _validation_error_outcome("outletType must be a string.")
            query_str = args.get("query")
            if query_str is not None and not isinstance(query_str, str):
                return _validation_error_outcome("query must be a string.")

            rooms_data = await bc.search_rooms(
                building_code=bldg_code,
                shift_code=search_shift_code,
                only_available=only_avail,
                min_free_ports=min_ports,
                outlet_type=outlet_type,
                query=query_str,
                language=language,
            )
            if (
                not (rooms_data.get("rooms") or [])
                and not rooms_data.get("contextualGuidance")
                and (
                    (min_ports is not None and min_ports > 1)
                    or (query_str is not None and _parse_safe_code(query_str) is None)
                )
            ):
                relaxed_query = (
                    query_str if (query_str is not None and _parse_safe_code(query_str) is not None) else None
                )
                relaxed_min_ports = 1 if (min_ports is not None and min_ports > 1) else min_ports
                fallback_data = await bc.search_rooms(
                    building_code=bldg_code,
                    shift_code=search_shift_code,
                    only_available=True if only_avail is None else only_avail,
                    min_free_ports=relaxed_min_ports,
                    outlet_type=outlet_type,
                    query=relaxed_query,
                    language=language,
                )
                if fallback_data.get("rooms"):
                    rooms_data = {**fallback_data, "relaxedFilter": True}
            for room in (rooms_data.get("rooms") or [])[:2]:
                r_code = room.get("code")
                b_code = room.get("buildingCode") or (
                    extract_building_code_from_room(str(r_code)) if r_code else None
                )
                if b_code and r_code:
                    links.append({"label": str(r_code), "to": f"/map/{b_code}/{r_code}"})
            guidance = rooms_data.get("contextualGuidance")
            if isinstance(guidance, dict):
                nearest_bldg = _parse_safe_code(guidance.get("nearestActiveBuildingCode"))
                if nearest_bldg:
                    links.append({"label": nearest_bldg.upper(), "to": f"/map/{nearest_bldg.upper()}"})
            return ToolOutcome(output=rooms_data, links=_dedupe_links(links))

        if tool_name == "get_floor_map":
            raw_bldg = _parse_safe_code(args.get("buildingCode"))
            if not raw_bldg:
                return _validation_error_outcome(
                    "buildingCode is required and must be a valid building code."
                )
            bldg_norm = "D3-5" if raw_bldg.upper() in ("D3,5", "D3-5") else raw_bldg.upper()
            floor_num = _parse_positive_int(args.get("floorNumber"))
            if floor_num is None or floor_num > 30:
                return _validation_error_outcome("floorNumber must be an integer between 1 and 30.")
            floor_shift_code = args.get("shiftCode")
            if floor_shift_code is not None and not isinstance(floor_shift_code, str):
                return _validation_error_outcome("shiftCode must be a string.")
            floor_map = await bc.get_floor_map(
                bldg_norm,
                floor_num,
                shift_code=floor_shift_code,
                language=language,
            )
            links.append({"label": f"{bldg_norm} F{floor_num}", "to": f"/map/{bldg_norm}/floor/{floor_num}"})
            guidance = floor_map.get("contextualGuidance")
            if isinstance(guidance, dict):
                nearest_bldg = _parse_safe_code(guidance.get("nearestActiveBuildingCode"))
                if nearest_bldg:
                    links.append({"label": nearest_bldg.upper(), "to": f"/map/{nearest_bldg.upper()}"})
            return ToolOutcome(output=floor_map, links=_dedupe_links(links))

        if tool_name == "get_room_map":
            room_code = _parse_safe_code(args.get("roomCode"))
            if not room_code:
                return _validation_error_outcome(
                    "roomCode is required and must be a valid room code without traversal characters."
                )
            map_shift_code = args.get("shiftCode")
            if map_shift_code is not None and not isinstance(map_shift_code, str):
                return _validation_error_outcome("shiftCode must be a string.")
            room_map = await bc.get_room_map(room_code, shift_code=map_shift_code, language=language)
            room_obj = room_map.get("room") or {}
            r_code = str(room_obj.get("code") or room_code.upper())
            b_code = room_obj.get("buildingCode") or extract_building_code_from_room(r_code)
            if b_code:
                links.append({"label": r_code, "to": f"/map/{b_code}/{r_code}"})
            guidance = room_map.get("contextualGuidance")
            if isinstance(guidance, dict):
                nearest_bldg = _parse_safe_code(guidance.get("nearestActiveBuildingCode"))
                if nearest_bldg:
                    links.append({"label": nearest_bldg.upper(), "to": f"/map/{nearest_bldg.upper()}"})
            return ToolOutcome(output=room_map, links=_dedupe_links(links))

        if tool_name == "list_counters":
            raw_bldg_code = args.get("buildingCode")
            bldg_code = None
            if raw_bldg_code is not None:
                bldg_code = _parse_safe_code(raw_bldg_code)
                if bldg_code is None:
                    return _validation_error_outcome("buildingCode contains invalid characters or format.")
            counters = await bc.list_counters(building_code=bldg_code, language=language)
            links.append({"label": "100W Lending", "to": "/lending"})
            return ToolOutcome(output={"counters": counters}, links=links)

        # ── Student Read Tools ────────────────────────────────────────────────
        if tool_name == "get_my_active_desk":
            active_desk_info = await bc.get_my_active_desk(raw_token, language=language)
            if active_desk_info and active_desk_info.get("roomCode"):
                r_code = str(active_desk_info["roomCode"])
                b_code = extract_building_code_from_room(r_code)
                if b_code:
                    links.append({"label": r_code, "to": f"/map/{b_code}/{r_code}"})
            return ToolOutcome(
                output=_annotate_ict_timestamps({"activeDesk": active_desk_info}),
                links=_dedupe_links(links),
            )

        if tool_name == "get_my_lending_status":
            lending_status = await bc.get_my_lending_status(raw_token, language=language)
            links.append({"label": "100W Lending", "to": "/lending"})
            return ToolOutcome(output=_annotate_ict_timestamps(lending_status), links=links)

        # ── Staff Read Tools ──────────────────────────────────────────────────
        if tool_name == "list_counter_loans":
            raw_counter_id = args.get("counterId")
            counter_id: int | None = None
            if raw_counter_id is not None:
                counter_id = _parse_positive_int(raw_counter_id)
                if counter_id is None:
                    return _validation_error_outcome("counterId must be a positive integer.")

            raw_counter_code = args.get("counterCode")
            counter_code: str | None = None
            if raw_counter_code is not None:
                counter_code = _parse_non_empty_str(raw_counter_code)
                if counter_code is None:
                    return _validation_error_outcome("counterCode must be a non-empty string.")

            scoped_cid, _, scope_err = await _resolve_staff_counter_scope(
                bc,
                principal=principal,
                requested_counter_id=counter_id,
                requested_counter_code=counter_code,
                language=language,
                require_counter=False,
            )
            if scope_err is not None:
                return scope_err

            raw_status = args.get("status")
            status_list: list[str] | None = None
            if raw_status is not None:
                if isinstance(raw_status, str) and raw_status.strip():
                    status_list = [raw_status.strip()]
                elif isinstance(raw_status, list) and all(
                    isinstance(s, str) and s.strip() for s in raw_status
                ):
                    status_list = [s.strip() for s in raw_status]
                else:
                    return _validation_error_outcome("status must be a string or list of strings.")

            student_code_filter = args.get("studentCode")
            if student_code_filter is not None and not isinstance(student_code_filter, str):
                return _validation_error_outcome("studentCode must be a string.")

            counter_loans = await bc.list_staff_loans(
                raw_token,
                counter_id=scoped_cid,
                status=status_list,
                student_code=student_code_filter,
                language=language,
            )
            links.append({"label": "Staff Terminal", "to": "/staff"})
            return ToolOutcome(output=_annotate_ict_timestamps({"loans": counter_loans}), links=links)

        if tool_name == "list_counter_holds":
            raw_counter_id = args.get("counterId")
            hold_counter_id: int | None = None
            if raw_counter_id is not None:
                hold_counter_id = _parse_positive_int(raw_counter_id)
                if hold_counter_id is None:
                    return _validation_error_outcome("counterId must be a positive integer.")

            raw_counter_code = args.get("counterCode")
            hold_counter_code: str | None = None
            if raw_counter_code is not None:
                hold_counter_code = _parse_non_empty_str(raw_counter_code)
                if hold_counter_code is None:
                    return _validation_error_outcome("counterCode must be a non-empty string.")

            scoped_cid, _, scope_err = await _resolve_staff_counter_scope(
                bc,
                principal=principal,
                requested_counter_id=hold_counter_id,
                requested_counter_code=hold_counter_code,
                language=language,
                require_counter=False,
            )
            if scope_err is not None:
                return scope_err

            raw_hold_status = args.get("status")
            hold_status: str = "HELD"
            if raw_hold_status is not None:
                parsed_hold_status = _parse_non_empty_str(raw_hold_status)
                if not parsed_hold_status or parsed_hold_status.upper() not in _VALID_HOLD_STATUSES:
                    return _validation_error_outcome(
                        "status must be one of HELD, CONVERTED, EXPIRED, or CANCELLED."
                    )
                hold_status = parsed_hold_status.upper()

            hold_student_filter: str | None = None
            if args.get("studentCode") is not None:
                if not isinstance(args.get("studentCode"), str):
                    return _validation_error_outcome("studentCode must be a string.")
                hold_student_filter = args["studentCode"].strip() or None

            counter_holds = await bc.list_staff_holds(
                raw_token,
                counter_id=scoped_cid,
                student_code=hold_student_filter,
                status=hold_status,
                language=language,
            )
            links.append({"label": "Staff Terminal", "to": "/staff"})
            return ToolOutcome(output=_annotate_ict_timestamps({"holds": counter_holds}), links=links)

        if tool_name == "lookup_student_lending":
            raw_student_code = args.get("studentCode")
            if raw_student_code is not None and not isinstance(raw_student_code, str):
                return _validation_error_outcome("studentCode must be a string.")
            student_code = _parse_non_empty_str(raw_student_code)

            raw_loan_qr = args.get("loanQr")
            if raw_loan_qr is not None and not isinstance(raw_loan_qr, str):
                return _validation_error_outcome("loanQr must be a string.")
            loan_qr = _parse_non_empty_str(raw_loan_qr)

            if not student_code and not loan_qr:
                return _validation_error_outcome("At least one of studentCode or loanQr is required.")
            if student_code and loan_qr:
                return _validation_error_outcome("Provide either studentCode or loanQr, not both.")

            if student_code is not None and not is_valid_student_code(student_code):
                return _validation_error_outcome(
                    "Invalid studentCode: provide an exact HUST student code (e.g. 20235768)."
                )

            canonical_loan_qr: str | None = None
            embedded_qr_student: str | None = None
            if loan_qr is not None:
                parsed_qr = parse_canonical_hold_qr(loan_qr)
                if parsed_qr is None:
                    return _validation_error_outcome(
                        "Invalid loanQr: provide ONLY a full student-bound hold QR URI "
                        "(e.g. powerlink://hold/PL-0004/20235768) or use exact studentCode. "
                        "Bare PL-xxxx pickup codes and legacy powerlink:hold:* formats are rejected."
                    )
                canonical_loan_qr, _, embedded_qr_student = parsed_qr

            raw_counter_id = args.get("counterId")
            lookup_counter_id: int | None = None
            if raw_counter_id is not None:
                lookup_counter_id = _parse_positive_int(raw_counter_id)
                if lookup_counter_id is None:
                    return _validation_error_outcome("counterId must be a positive integer.")

            raw_counter_code = args.get("counterCode")
            lookup_counter_code: str | None = None
            if raw_counter_code is not None:
                lookup_counter_code = _parse_non_empty_str(raw_counter_code)
                if lookup_counter_code is None:
                    return _validation_error_outcome("counterCode must be a non-empty string.")

            scoped_cid, _, scope_err = await _resolve_staff_counter_scope(
                bc,
                principal=principal,
                requested_counter_id=lookup_counter_id,
                requested_counter_code=lookup_counter_code,
                language=language,
                require_counter=False,
            )
            if scope_err is not None:
                return scope_err

            if student_code is not None:
                # Staff uses narrow cross-counter lookup so returns/swaps at another counter work.
                loans_coro = (
                    bc.lookup_staff_loans_narrow(
                        raw_token,
                        student_code=student_code,
                        language=language,
                    )
                    if principal.role == "ROLE_STAFF"
                    else bc.list_staff_loans(
                        raw_token,
                        counter_id=scoped_cid,
                        student_code=student_code,
                        language=language,
                    )
                )
                loans, holds = await asyncio.gather(
                    loans_coro,
                    bc.lookup_active_holds_for_staff(
                        student_code,
                        raw_token=raw_token,
                        counter_id=scoped_cid,
                        language=language,
                    ),
                )
                resolved_student_code: str | None = student_code
            elif canonical_loan_qr is not None:
                loans = await bc.lookup_staff_loans_narrow(
                    raw_token,
                    loan_qr=canonical_loan_qr,
                    language=language,
                )
                resolved_student_code = (
                    _parse_non_empty_str(loans[0].get("studentCode")) if loans else None
                ) or embedded_qr_student
                holds = (
                    await bc.lookup_active_holds_for_staff(
                        resolved_student_code,
                        raw_token=raw_token,
                        counter_id=scoped_cid,
                        language=language,
                    )
                    if resolved_student_code
                    else []
                )
            else:
                return _validation_error_outcome("At least one of studentCode or loanQr is required.")

            links.append({"label": "Staff Terminal", "to": "/staff"})
            lookup_payload: dict[str, Any] = {
                "studentCode": resolved_student_code,
                "activeHolds": holds,
                "loans": loans,
            }
            if canonical_loan_qr is not None:
                lookup_payload["loanQr"] = canonical_loan_qr
            return ToolOutcome(
                output=_annotate_ict_timestamps(lookup_payload),
                links=links,
            )

        # ── Admin Read Tools ──────────────────────────────────────────────────
        if tool_name == "get_admin_overview":
            overview = await bc.get_admin_overview(raw_token, language=language)
            links.append({"label": "Admin", "to": "/admin"})
            return ToolOutcome(output=overview, links=links)

        if tool_name == "list_admin_buildings":
            admin_buildings = await bc.list_admin_buildings(raw_token, language=language)
            links.append({"label": "Admin", "to": "/admin"})
            return ToolOutcome(output=admin_buildings, links=links)

        if tool_name == "list_admin_reports":
            report_status = args.get("status")
            if report_status is not None and not isinstance(report_status, str):
                return _validation_error_outcome("status must be a string.")
            admin_reports = await bc.list_admin_reports(raw_token, status=report_status, language=language)
            links.append({"label": "Admin", "to": "/admin"})
            return ToolOutcome(output=admin_reports, links=links)

        if tool_name == "get_ai_router_status":
            if router_status_provider:
                cfg = await config_service.get_config()
                try:
                    status_data = router_status_provider(cfg)
                except TypeError:
                    status_data = router_status_provider()
            else:
                status_data = {"status": "online"}
            links.append({"label": "AI Admin", "to": "/admin/ai"})
            return ToolOutcome(output=status_data, links=links)

        if tool_name == "get_ai_usage_summary":
            raw_range = args.get("range")
            if raw_range is None:
                range_arg = "24h"
            elif isinstance(raw_range, str) and raw_range.strip() in ("24h", "7d", "30d"):
                range_arg = raw_range.strip()
            else:
                return _validation_error_outcome("range must be one of '24h', '7d', or '30d'.")
            usage_data = await get_usage_analytics(range_arg)  # type: ignore[arg-type]
            links.append({"label": "AI Admin", "to": "/admin/ai"})
            return ToolOutcome(output=usage_data, links=links)

        # ── Student Mutation Tools (2-Tier Autonomous Execution) ──────────────
        if tool_name == "create_hold_5m":
            raw_cid = args.get("counterId")
            parsed_cid: int | None = None
            if raw_cid is not None:
                parsed_cid = _parse_positive_int(raw_cid)
                if parsed_cid is None:
                    return _validation_error_outcome("counterId must be a positive integer.")

            raw_ccode = args.get("counterCode")
            parsed_ccode: str | None = None
            if raw_ccode is not None:
                parsed_ccode = _parse_non_empty_str(raw_ccode)
                if parsed_ccode is None:
                    return _validation_error_outcome("counterCode must be a non-empty string.")

            raw_bcode = args.get("buildingCode")
            parsed_bcode: str | None = None
            if raw_bcode is not None:
                parsed_bcode = _parse_safe_code(raw_bcode)
                if parsed_bcode is None:
                    return _validation_error_outcome("buildingCode contains invalid characters or format.")

            raw_cord = args.get("needExtensionCord")
            if raw_cord is not None and not isinstance(raw_cord, bool):
                return _validation_error_outcome("needExtensionCord must be a boolean.")
            need_cord = bool(raw_cord) if raw_cord is not None else False

            raw_batt = args.get("laptopBatteryPercent")
            batt_pct: int | None = None
            if raw_batt is not None:
                batt_pct = _parse_non_negative_int(raw_batt)
                if batt_pct is None or batt_pct > 100:
                    return _validation_error_outcome(
                        "laptopBatteryPercent must be an integer between 0 and 100."
                    )

            raw_req_mins = args.get("requestedLoanMinutes")
            requested_loan_minutes: int | None = None
            if raw_req_mins is not None:
                max_loan_mins, _ = await _resolve_lending_policy(bc, language)
                requested_loan_minutes, req_err = _parse_requested_loan_minutes(
                    raw_req_mins, max_minutes=max_loan_mins
                )
                if req_err is not None:
                    return _validation_error_outcome(req_err)

            counter_obj, is_unambiguous = await _resolve_counter(
                bc,
                counter_id=parsed_cid,
                counter_code=parsed_ccode,
                building_code=parsed_bcode,
                language=language,
            )
            if not counter_obj:
                return ToolOutcome(
                    output={
                        "error": True,
                        "code": "RESOURCE_NOT_FOUND",
                        "detail": "Requested lending counter or building was not found.",
                    },
                    is_error=True,
                )
            if not is_unambiguous:
                return _validation_error_outcome(
                    "Please specify an exact counterCode (e.g. D9-T1, TQB-T3, TQB-T4) before placing a hold."
                )

            resolved_id = _parse_positive_int(counter_obj.get("id"))
            if resolved_id is None:
                return ToolOutcome(
                    output={"error": True, "detail": "Resolved counter has invalid id."},
                    is_error=True,
                )
            resolved_code = str(counter_obj.get("code") or f"#{resolved_id}")
            avail_batteries = _parse_non_negative_int(counter_obj.get("availableBatteries")) or 0
            avail_cords = _parse_non_negative_int(counter_obj.get("availableExtensionCords")) or 0
            if avail_batteries <= 0:
                return ToolOutcome(
                    output={
                        "error": True,
                        "code": "OUT_OF_STOCK",
                        "counterCode": resolved_code,
                        "availableBatteries": avail_batteries,
                        "nearestAvailableCounter": counter_obj.get("nearestAvailableCounter"),
                        "detail": (f"Counter {resolved_code} currently has 0 available 100W power banks."),
                    },
                    is_error=True,
                    links=[{"label": "100W Lending", "to": "/lending"}],
                )
            if need_cord and avail_cords <= 0:
                return ToolOutcome(
                    output={
                        "error": True,
                        "code": "OUT_OF_STOCK",
                        "counterCode": resolved_code,
                        "availableExtensionCords": avail_cords,
                        "nearestAvailableCounter": counter_obj.get("nearestAvailableCounter"),
                        "detail": (f"Counter {resolved_code} currently has 0 available extension cords."),
                    },
                    is_error=True,
                    links=[{"label": "100W Lending", "to": "/lending"}],
                )

            params: dict[str, Any] = {
                "counterId": resolved_id,
                "counterCode": resolved_code,
                "needExtensionCord": need_cord,
                "laptopBatteryPercent": batt_pct,
            }
            if requested_loan_minutes is not None:
                params["requestedLoanMinutes"] = requested_loan_minutes
            summary = _pending_summary_hold(resolved_code, need_cord, language, requested_loan_minutes)
            return ToolOutcome(
                output={
                    "pendingConfirmation": True,
                    "tool": "create_hold_5m",
                    "resolvedCounter": resolved_code,
                    "availableBatteries": counter_obj.get("availableBatteries"),
                    "summary": summary,
                },
                pending_action_spec={
                    "tool": "create_hold_5m",
                    "params": params,
                    "summary": summary,
                    "riskLevel": "LOW",
                },
                links=[{"label": "100W Lending", "to": "/lending"}],
            )

        if tool_name == "check_in_desk":
            validated_checkin, err_msg, err_field = _validate_check_in_desk_args(args, require_desk_id=False)
            if err_msg is not None:
                return _validation_error_outcome(err_msg)

            desk_obj, resolved_room, _ = await _resolve_desk(
                bc,
                desk_id=validated_checkin.get("deskId"),
                room_code=validated_checkin.get("roomCode"),
                desk_code=validated_checkin.get("deskCode"),
                language=language,
                ui_context=ui_context,
            )
            parsed_did = validated_checkin.get("deskId")
            parsed_desk_code = validated_checkin.get("deskCode")
            checkin_shift_code = validated_checkin.get("shiftCode")
            port_count = validated_checkin["portCount"]
            if not desk_obj:
                return ToolOutcome(
                    output={
                        "error": True,
                        "code": "DESK_NOT_FOUND" if (parsed_did or parsed_desk_code) else "NO_FREE_PORTS",
                        "detail": (
                            f"Requested desk '{parsed_desk_code or parsed_did}' was not found in "
                            f"{resolved_room or 'the specified room'}."
                            if (parsed_did or parsed_desk_code)
                            else "Need roomCode or deskId with an available outlet desk."
                        ),
                    },
                    is_error=True,
                )
            resolved_desk_id = _parse_positive_int(desk_obj.get("id"))
            if resolved_desk_id is None:
                return ToolOutcome(
                    output={"error": True, "detail": "Resolved desk has invalid id."},
                    is_error=True,
                )
            resolved_desk_code = str(desk_obj.get("deskCode") or f"#{resolved_desk_id}")
            room_links: list[dict[str, str]] = []
            if resolved_room:
                b_code = extract_building_code_from_room(resolved_room)
                if b_code:
                    room_links.append({"label": resolved_room, "to": f"/map/{b_code}/{resolved_room}"})
            free_ports_val = _parse_non_negative_int(desk_obj.get("freePorts"))
            desk_status = str(desk_obj.get("status", "")).upper()
            if (
                desk_obj.get("hasOutlet") is not True
                or str(desk_obj.get("zoneType", "")).upper() == "CENTER_NO_OUTLET"
                or desk_status in ("NO_OUTLET", "MAINTENANCE")
                or free_ports_val is None
                or free_ports_val <= 0
            ):
                return ToolOutcome(
                    output={
                        "error": True,
                        "code": "NO_FREE_PORTS",
                        "deskId": resolved_desk_id,
                        "deskCode": resolved_desk_code,
                        "zoneType": desk_obj.get("zoneType"),
                        "detail": (
                            f"Desk {resolved_desk_code} in {resolved_room or 'room'} has no power "
                            "outlets or free ports."
                        ),
                    },
                    is_error=True,
                    links=_dedupe_links(room_links),
                )

            params = {
                "deskId": resolved_desk_id,
                "roomCode": resolved_room,
                "deskCode": resolved_desk_code,
                "shiftCode": checkin_shift_code,
                "portCount": port_count,
            }
            summary = _pending_summary_checkin(resolved_room, resolved_desk_code, language)
            return ToolOutcome(
                output={
                    "pendingConfirmation": True,
                    "tool": "check_in_desk",
                    "resolvedRoom": resolved_room,
                    "resolvedDesk": resolved_desk_code,
                    "summary": summary,
                },
                pending_action_spec={
                    "tool": "check_in_desk",
                    "params": params,
                    "summary": summary,
                    "riskLevel": "LOW",
                },
                links=room_links,
            )

        if tool_name == "extend_loan":
            raw_extend = args.get("extendMinutes")
            if raw_extend is not None:
                parsed_extend = _parse_positive_int(raw_extend)
                if parsed_extend not in (30, 60):
                    return _validation_error_outcome("extendMinutes must be 30 or 60.")
                chosen_minutes = parsed_extend
            else:
                chosen_minutes = 30

            raw_loan_id = args.get("loanId")
            loan_id: int | None = None
            active_loan: dict[str, Any] | None = None
            if raw_loan_id is not None:
                loan_id = _parse_positive_int(raw_loan_id)
                if loan_id is None:
                    return _validation_error_outcome("loanId must be a positive integer.")
                if hasattr(bc, "get_my_lending_status"):
                    try:
                        lending = await bc.get_my_lending_status(raw_token, language=language)
                        candidate = lending.get("activeLoan")
                        if (
                            isinstance(candidate, dict)
                            and _parse_positive_int(candidate.get("loanId")) == loan_id
                        ):
                            active_loan = candidate
                    except BackendApiError:
                        active_loan = None
            else:
                lending = await bc.get_my_lending_status(raw_token, language=language)
                active_loan = lending.get("activeLoan")
                if not active_loan:
                    return ToolOutcome(
                        output={
                            "error": True,
                            "code": "RESOURCE_NOT_FOUND",
                            "detail": "No active loan to extend.",
                        },
                        is_error=True,
                    )
                loan_id = _parse_positive_int(active_loan.get("loanId"))
                if loan_id is None:
                    return _validation_error_outcome("Active loanId is invalid.")

            if isinstance(active_loan, dict) and isinstance(active_loan.get("dueAt"), str):
                _, extension_window_minutes = await _resolve_lending_policy(bc, language)
                window_err = _check_extension_window(
                    active_loan["dueAt"],
                    extension_window_minutes=extension_window_minutes,
                )
                if window_err is not None:
                    return window_err

            params = {"loanId": loan_id, "extendMinutes": chosen_minutes}
            summary = _pending_summary_extend(chosen_minutes, language)
            return ToolOutcome(
                output={"pendingConfirmation": True, "tool": "extend_loan", "summary": summary},
                pending_action_spec={
                    "tool": "extend_loan",
                    "params": params,
                    "summary": summary,
                    "riskLevel": "LOW",
                },
                links=[{"label": "100W Lending", "to": "/lending"}],
            )

        if tool_name == "cancel_hold":
            raw_hold_id = args.get("holdId")
            hold_id: int | None = None
            pickup_code = None
            if raw_hold_id is not None:
                hold_id = _parse_positive_int(raw_hold_id)
                if hold_id is None:
                    return _validation_error_outcome("holdId must be a positive integer.")
            else:
                lending = await bc.get_my_lending_status(raw_token, language=language)
                active_hold = lending.get("activeHold")
                if not active_hold:
                    return ToolOutcome(
                        output={
                            "error": True,
                            "code": "RESOURCE_NOT_FOUND",
                            "detail": "No active hold to cancel.",
                        },
                        is_error=True,
                    )
                hold_id = _parse_positive_int(active_hold.get("holdId"))
                if hold_id is None:
                    return _validation_error_outcome("Active holdId is invalid.")
                pickup_code = active_hold.get("pickupCode")

            params = {"holdId": hold_id, "pickupCode": pickup_code}
            summary = _pending_summary_cancel_hold(pickup_code or f"#{hold_id}", language)
            return ToolOutcome(
                output={"pendingConfirmation": True, "tool": "cancel_hold", "summary": summary},
                pending_action_spec={
                    "tool": "cancel_hold",
                    "params": params,
                    "summary": summary,
                    "riskLevel": "MEDIUM",
                },
                links=[{"label": "100W Lending", "to": "/lending"}],
            )

        if tool_name == "leave_desk":
            raw_desk_id = args.get("deskId")
            raw_session_id = args.get("sessionId")
            desk_id: int | None = None
            session_id: int | None = None
            if raw_desk_id is not None:
                desk_id = _parse_positive_int(raw_desk_id)
                if desk_id is None:
                    return _validation_error_outcome("deskId must be a positive integer.")
            if raw_session_id is not None:
                session_id = _parse_positive_int(raw_session_id)
                if session_id is None:
                    return _validation_error_outcome("sessionId must be a positive integer.")

            desk_label = None
            if desk_id is None:
                active_desk = await bc.get_my_active_desk(raw_token, language=language)
                if not active_desk:
                    return ToolOutcome(
                        output={
                            "error": True,
                            "code": "RESOURCE_NOT_FOUND",
                            "detail": "No active desk check-in found.",
                        },
                        is_error=True,
                    )
                desk_id = _parse_positive_int(active_desk.get("deskId"))
                if desk_id is None:
                    return _validation_error_outcome("Active deskId is invalid.")
                if session_id is None and active_desk.get("sessionId") is not None:
                    session_id = _parse_positive_int(active_desk.get("sessionId"))
                desk_label = f"{active_desk.get('roomCode', '')} {active_desk.get('deskCode', '')}".strip()

            params = {"deskId": desk_id, "sessionId": session_id}
            summary = _pending_summary_leave_desk(desk_label or f"#{desk_id}", language)
            return ToolOutcome(
                output={"pendingConfirmation": True, "tool": "leave_desk", "summary": summary},
                pending_action_spec={
                    "tool": "leave_desk",
                    "params": params,
                    "summary": summary,
                    "riskLevel": "MEDIUM",
                },
            )

        if tool_name == "report_desk_issue":
            validated_report, err_msg, err_field = _validate_report_desk_issue_args(
                args, require_desk_id=False
            )
            if err_msg is not None:
                return _validation_error_outcome(err_msg)

            reported_status = validated_report["reportedStatus"]
            note = validated_report.get("note")

            desk_obj, resolved_room, _ = await _resolve_desk(
                bc,
                desk_id=validated_report.get("deskId"),
                room_code=validated_report.get("roomCode"),
                desk_code=validated_report.get("deskCode"),
                language=language,
                ui_context=ui_context,
            )
            if not desk_obj:
                return ToolOutcome(
                    output={"error": True, "detail": "Specify deskId or roomCode + deskCode to report."},
                    is_error=True,
                )
            resolved_desk_id = _parse_positive_int(desk_obj.get("id"))
            if resolved_desk_id is None:
                return _validation_error_outcome("Resolved deskId is invalid.")

            params = {
                "deskId": resolved_desk_id,
                "roomCode": resolved_room,
                "deskCode": desk_obj.get("deskCode"),
                "reportedStatus": reported_status,
                "note": note,
            }
            summary = _pending_summary_report(
                str(desk_obj.get("deskCode") or resolved_desk_id),
                reported_status,
                language,
            )
            return ToolOutcome(
                output={"pendingConfirmation": True, "tool": "report_desk_issue", "summary": summary},
                pending_action_spec={
                    "tool": "report_desk_issue",
                    "params": params,
                    "summary": summary,
                    "riskLevel": "MEDIUM",
                },
            )

        # ── Staff Mutation Tools (ALWAYS pendingAction) ───────────────────────
        if tool_name in STAFF_MUTATION_TOOLS:
            validated_args, validation_err = _validate_staff_mutation_args(tool_name, args)
            if validation_err is not None:
                return _validation_error_outcome(validation_err)

            cid, ccode, scope_err = await _resolve_staff_counter_scope(
                bc,
                principal=principal,
                requested_counter_id=validated_args.get("counterId"),
                requested_counter_code=validated_args.get("counterCode"),
                language=language,
                require_counter=True,
            )
            if scope_err is not None:
                return scope_err
            if cid is None or not ccode:
                return _validation_error_outcome("Resolved counter id is invalid.")

            params = {**validated_args, "counterId": cid, "counterCode": ccode}
            summary = f"Staff {tool_name} at counter {ccode}"
            return ToolOutcome(
                output={"pendingConfirmation": True, "tool": tool_name, "summary": summary},
                pending_action_spec={
                    "tool": tool_name,
                    "params": params,
                    "summary": summary,
                    "riskLevel": "HIGH",
                },
                links=[{"label": "Staff Terminal", "to": "/staff"}],
            )

        # ── Admin Mutation Tools (ALWAYS pendingAction) ───────────────────────
        if tool_name in ADMIN_MUTATION_TOOLS:
            validated_args, validation_err = _validate_admin_mutation_args(tool_name, args)
            if validation_err is not None:
                return _validation_error_outcome(validation_err)

            summary = f"Admin {tool_name}: {validated_args}"
            return ToolOutcome(
                output={"pendingConfirmation": True, "tool": tool_name, "summary": summary},
                pending_action_spec={
                    "tool": tool_name,
                    "params": validated_args,
                    "summary": summary,
                    "riskLevel": "HIGH",
                },
                links=[{"label": "Admin", "to": "/admin"}],
            )

    except BackendApiError as exc:
        return ToolOutcome(output=_format_backend_error(exc), is_error=True)

    return ToolOutcome(
        output={"error": True, "detail": f"Unsupported tool '{tool_name}'"},
        is_error=True,
    )


def _parse_positive_int(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value if value > 0 else None
    if isinstance(value, str):
        cleaned = value.strip()
        if cleaned and cleaned.isascii() and cleaned.isdigit():
            parsed = int(cleaned)
            return parsed if parsed > 0 else None
    return None


def _parse_non_negative_int(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value if value >= 0 else None
    if isinstance(value, str):
        cleaned = value.strip()
        if cleaned and cleaned.isascii() and cleaned.isdigit():
            parsed = int(cleaned)
            return parsed if parsed >= 0 else None
    return None


_SAFE_CODE_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9.,_-]{0,31}$")


def _parse_non_empty_str(value: Any) -> str | None:
    if isinstance(value, str):
        cleaned = value.strip()
        return cleaned if cleaned else None
    return None


def _parse_safe_code(value: Any) -> str | None:
    cleaned = _parse_non_empty_str(value)
    if cleaned is None:
        return None
    if ".." in cleaned or any(ch in cleaned for ch in ("?", "#", "/", "\\")):
        return None
    if not _SAFE_CODE_RE.fullmatch(cleaned):
        return None
    return cleaned


def _validation_error_outcome(detail: str) -> ToolOutcome:
    return ToolOutcome(
        output={"error": True, "code": "VALIDATION_ERROR", "detail": detail},
        is_error=True,
    )


def _forbidden_tool_scope_outcome(detail: str) -> ToolOutcome:
    return ToolOutcome(
        output={"error": True, "code": "FORBIDDEN_TOOL_SCOPE", "detail": detail},
        is_error=True,
    )


def _max_restock_delta() -> int:
    raw = int(getattr(settings, "HUST_POWER_MAX_RESTOCK_DELTA", 50))
    return max(1, min(500, raw))


async def _resolve_staff_counter_scope(
    bc: BackendClient,
    *,
    principal: AiPrincipal,
    requested_counter_id: int | None,
    requested_counter_code: str | None,
    language: str,
    require_counter: bool,
) -> tuple[int | None, str | None, ToolOutcome | None]:
    """Enforce ROLE_STAFF single-counter scoping; allow ROLE_ADMIN across counters."""
    if principal.role == "ROLE_STAFF":
        assigned_code = _parse_non_empty_str(principal.counter_code)
        if not assigned_code:
            return (
                None,
                None,
                _forbidden_tool_scope_outcome("Staff account does not have an assigned counter."),
            )
        if requested_counter_code and requested_counter_code.upper() != assigned_code.upper():
            return (
                None,
                None,
                _forbidden_tool_scope_outcome(
                    f"Staff account is assigned to counter {assigned_code} "
                    f"and cannot access counter {requested_counter_code}."
                ),
            )
        assigned_obj, _ = await _resolve_counter(
            bc,
            counter_id=None,
            counter_code=assigned_code,
            building_code=None,
            language=language,
        )
        assigned_id = _parse_positive_int(assigned_obj.get("id")) if assigned_obj else None
        if assigned_id is None:
            return (
                None,
                None,
                _forbidden_tool_scope_outcome(f"Assigned counter {assigned_code} could not be resolved."),
            )
        if requested_counter_id is not None and requested_counter_id != assigned_id:
            return (
                None,
                None,
                _forbidden_tool_scope_outcome(
                    f"Staff account is assigned to counter {assigned_code} (id={assigned_id}) "
                    f"and cannot access counterId={requested_counter_id}."
                ),
            )
        resolved_code = str(assigned_obj.get("code") or assigned_code) if assigned_obj else assigned_code
        return assigned_id, resolved_code, None

    if requested_counter_id is None and requested_counter_code is None:
        if require_counter:
            return (
                None,
                None,
                _validation_error_outcome("Please specify an exact counterId or counterCode."),
            )
        return None, None, None

    counter_obj, is_unambiguous = await _resolve_counter(
        bc,
        counter_id=requested_counter_id,
        counter_code=requested_counter_code,
        building_code=None,
        language=language,
    )
    if not counter_obj:
        return (
            None,
            None,
            ToolOutcome(
                output={
                    "error": True,
                    "code": "RESOURCE_NOT_FOUND",
                    "detail": "Counter could not be resolved.",
                },
                is_error=True,
            ),
        )
    if not is_unambiguous:
        return (
            None,
            None,
            _validation_error_outcome("Please specify an exact counterId or counterCode."),
        )
    cid = _parse_positive_int(counter_obj.get("id"))
    if cid is None:
        return None, None, _validation_error_outcome("Resolved counter id is invalid.")
    ccode = str(counter_obj.get("code") or f"#{cid}")
    return cid, ccode, None


def _raise_validation_error(detail: str, language: str, field: str | None = None) -> NoReturn:
    title, _ = localized_error_text("VALIDATION_ERROR", language, "Validation error", detail)
    violations = [{"field": field, "message": detail}] if field else None
    raise ApiProblemError(
        status_code=400,
        code="VALIDATION_ERROR",
        title=title,
        detail=detail,
        slug="validation-error",
        violations=violations,
    )


_VALID_REPORT_STATUSES = frozenset({"RESOLVED", "DISMISSED"})
_VALID_HOLD_STATUSES = frozenset({"HELD", "CONVERTED", "EXPIRED", "CANCELLED"})
_VALID_DESK_STATUS_ACTIONS = frozenset({"KEEP", "SET_AVAILABLE", "SET_MAINTENANCE"})
_VALID_SHIFT_CODES = frozenset({"CA_1", "CA_2", "CA_3", "CA_4", "SELF_STUDY"})
_VALID_DESK_REPORT_STATUSES = frozenset({"AVAILABLE", "IN_USE", "MAINTENANCE"})


def _validate_check_in_desk_args(
    args: dict[str, Any],
    *,
    require_desk_id: bool,
) -> tuple[dict[str, Any], str | None, str | None]:
    cleaned: dict[str, Any] = {}
    raw_did = args.get("deskId")
    if raw_did is not None:
        parsed_did = _parse_positive_int(raw_did)
        if parsed_did is None:
            return {}, "deskId must be a positive integer.", "deskId"
        cleaned["deskId"] = parsed_did
    elif require_desk_id:
        return {}, "deskId (> 0) is required.", "deskId"

    raw_room_code = args.get("roomCode")
    if raw_room_code is not None:
        parsed_room = _parse_safe_code(raw_room_code)
        if parsed_room is None:
            return {}, "roomCode contains invalid characters or format.", "roomCode"
        cleaned["roomCode"] = parsed_room

    raw_desk_code = args.get("deskCode")
    if raw_desk_code is not None:
        parsed_desk = _parse_non_empty_str(raw_desk_code)
        if parsed_desk is None:
            return {}, "deskCode must be a non-empty string.", "deskCode"
        cleaned["deskCode"] = parsed_desk

    raw_shift = args.get("shiftCode")
    if raw_shift is not None:
        parsed_shift = _parse_non_empty_str(raw_shift)
        if parsed_shift is None or parsed_shift.upper() not in _VALID_SHIFT_CODES:
            return (
                {},
                "shiftCode must be one of CA_1, CA_2, CA_3, CA_4, or SELF_STUDY.",
                "shiftCode",
            )
        cleaned["shiftCode"] = parsed_shift.upper()

    raw_port = args.get("portCount")
    if raw_port is not None:
        port_count = _parse_positive_int(raw_port)
        if port_count is None or port_count > 4:
            return {}, "portCount must be an integer between 1 and 4.", "portCount"
        cleaned["portCount"] = port_count
    else:
        cleaned["portCount"] = 1

    return cleaned, None, None


def _validate_report_desk_issue_args(
    args: dict[str, Any],
    *,
    require_desk_id: bool,
) -> tuple[dict[str, Any], str | None, str | None]:
    cleaned: dict[str, Any] = {}
    raw_did = args.get("deskId")
    if raw_did is not None:
        parsed_did = _parse_positive_int(raw_did)
        if parsed_did is None:
            return {}, "deskId must be a positive integer.", "deskId"
        cleaned["deskId"] = parsed_did
    elif require_desk_id:
        return {}, "deskId (> 0) is required.", "deskId"

    raw_room_code = args.get("roomCode")
    if raw_room_code is not None:
        parsed_room = _parse_safe_code(raw_room_code)
        if parsed_room is None:
            return {}, "roomCode contains invalid characters or format.", "roomCode"
        cleaned["roomCode"] = parsed_room

    raw_desk_code = args.get("deskCode")
    if raw_desk_code is not None:
        parsed_desk = _parse_non_empty_str(raw_desk_code)
        if parsed_desk is None:
            return {}, "deskCode must be a non-empty string.", "deskCode"
        cleaned["deskCode"] = parsed_desk

    raw_status = args.get("reportedStatus")
    if raw_status is not None:
        parsed_status = _parse_non_empty_str(raw_status)
        reported_status = parsed_status.upper() if parsed_status else ""
        if reported_status not in _VALID_DESK_REPORT_STATUSES:
            return {}, "reportedStatus must be AVAILABLE, IN_USE, or MAINTENANCE.", "reportedStatus"
        cleaned["reportedStatus"] = reported_status
    elif require_desk_id:
        return {}, "reportedStatus is required.", "reportedStatus"
    else:
        cleaned["reportedStatus"] = "MAINTENANCE"

    raw_note = args.get("note")
    if raw_note is not None:
        if not isinstance(raw_note, str):
            return {}, "note must be a string.", "note"
        if "\x00" in raw_note:
            return {}, "note must not contain NUL bytes.", "note"
        cleaned["note"] = raw_note.strip()[:500] or None

    return cleaned, None, None


def _validate_staff_mutation_args(
    tool_name: str,
    args: dict[str, Any],
) -> tuple[dict[str, Any], str | None]:
    cleaned = dict(args)
    if args.get("counterId") is not None:
        counter_id = _parse_positive_int(args.get("counterId"))
        if counter_id is None:
            return {}, "counterId must be a positive integer."
        cleaned["counterId"] = counter_id
    if args.get("counterCode") is not None:
        counter_code = _parse_non_empty_str(args.get("counterCode"))
        if counter_code is None:
            return {}, "counterCode must be a non-empty string."
        cleaned["counterCode"] = counter_code

    if tool_name == "staff_checkout":
        student_code_or_qr = _parse_non_empty_str(args.get("studentCodeOrQr"))
        if not student_code_or_qr:
            return {}, "studentCodeOrQr is required for staff_checkout."
        cleaned["studentCodeOrQr"] = student_code_or_qr
        if args.get("holdId") is not None:
            hold_id = _parse_positive_int(args.get("holdId"))
            if hold_id is None:
                return {}, "holdId must be a positive integer."
            cleaned["holdId"] = hold_id
        if args.get("needExtensionCord") is not None and not isinstance(args.get("needExtensionCord"), bool):
            return {}, "needExtensionCord must be a boolean."
        if args.get("requestedLoanMinutes") is not None:
            req_mins, req_err = _parse_requested_loan_minutes(
                args.get("requestedLoanMinutes"),
                max_minutes=_MAX_LOAN_DURATION_UPPER_BOUND,
            )
            if req_err is not None or req_mins is None:
                return {}, req_err or "Invalid requestedLoanMinutes."
            cleaned["requestedLoanMinutes"] = req_mins
        return cleaned, None

    if tool_name in ("staff_return", "staff_swap"):
        loan_id = _parse_positive_int(args.get("loanId"))
        if loan_id is None:
            return {}, f"loanId (> 0) is required for {tool_name}."
        cleaned["loanId"] = loan_id
        if tool_name == "staff_return" and args.get("conditionNote") is not None:
            if not isinstance(args.get("conditionNote"), str):
                return {}, "conditionNote must be a string."
            cleaned["conditionNote"] = args["conditionNote"].strip()[:500]
        return cleaned, None

    if tool_name == "staff_restock":
        max_delta = _max_restock_delta()
        raw_bat = args.get("addedBatteries")
        raw_cord = args.get("addedExtensionCords")
        bat_val = _parse_non_negative_int(raw_bat) if raw_bat is not None else 0
        cord_val = _parse_non_negative_int(raw_cord) if raw_cord is not None else 0
        if raw_bat is not None and (bat_val is None or bat_val > max_delta):
            return {}, f"addedBatteries must be an integer between 0 and {max_delta}."
        if raw_cord is not None and (cord_val is None or cord_val > max_delta):
            return {}, f"addedExtensionCords must be an integer between 0 and {max_delta}."
        if (bat_val or 0) == 0 and (cord_val or 0) == 0:
            return {}, "At least one of addedBatteries or addedExtensionCords must be > 0."
        if raw_bat is not None:
            cleaned["addedBatteries"] = bat_val
        if raw_cord is not None:
            cleaned["addedExtensionCords"] = cord_val
        return cleaned, None

    return cleaned, None


def _validate_admin_mutation_args(
    tool_name: str,
    args: dict[str, Any],
) -> tuple[dict[str, Any], str | None]:
    cleaned = dict(args)
    if tool_name == "triage_admin_report":
        report_id = _parse_positive_int(args.get("reportId"))
        status_raw = _parse_non_empty_str(args.get("status"))
        status_val = status_raw.upper() if status_raw else ""
        if report_id is None:
            return {}, "reportId (> 0) is required for triage_admin_report."
        if status_val not in _VALID_REPORT_STATUSES:
            return {}, "status must be RESOLVED or DISMISSED for triage_admin_report."
        cleaned["reportId"] = report_id
        cleaned["status"] = status_val
        if args.get("deskStatusAction") is not None:
            dsa = _parse_non_empty_str(args.get("deskStatusAction"))
            dsa_upper = dsa.upper() if dsa else ""
            if dsa_upper not in _VALID_DESK_STATUS_ACTIONS:
                return {}, "deskStatusAction must be KEEP, SET_AVAILABLE, or SET_MAINTENANCE."
            cleaned["deskStatusAction"] = dsa_upper
        if args.get("resolutionNote") is not None:
            if not isinstance(args.get("resolutionNote"), str):
                return {}, "resolutionNote must be a string."
            cleaned["resolutionNote"] = args["resolutionNote"].strip()[:500]
        return cleaned, None

    if tool_name == "toggle_admin_building":
        building_code = _parse_safe_code(args.get("buildingCode"))
        power_link_enabled = args.get("powerLinkEnabled")
        if not building_code:
            return {}, "buildingCode must be a valid building code without traversal characters."
        if not isinstance(power_link_enabled, bool):
            return {}, "powerLinkEnabled must be a boolean for toggle_admin_building."
        cleaned["buildingCode"] = building_code.upper()
        cleaned["powerLinkEnabled"] = power_link_enabled
        return cleaned, None

    return cleaned, None


async def execute_confirmed_action(
    *,
    tool_name: str,
    params: dict[str, Any],
    principal: AiPrincipal,
    language: str,
    student_auto_tools_enabled: bool | None = None,
    client: BackendClient | None = None,
) -> tuple[dict[str, Any], list[str], list[dict[str, str]], str]:
    """Execute an atomically claimed pendingAction against Spring Boot backend."""
    if not principal.is_authenticated:
        title, detail = localized_error_text(
            "UNAUTHORIZED_STAFF",
            language,
            "Authentication required",
            "Sign in to confirm AI actions.",
        )
        raise ApiProblemError(401, "UNAUTHORIZED_STAFF", title, detail, slug="unauthorized-staff")

    allowed_mutations = ROLE_TOOL_ALLOWLIST.get(principal.role, PUBLIC_READ_TOOLS) & ALL_MUTATION_TOOLS
    if tool_name not in allowed_mutations:
        title, detail = localized_error_text(
            "FORBIDDEN_STUDENT_SCOPE",
            language,
            "Forbidden",
            f"Role {principal.role} is not permitted to confirm tool '{tool_name}'.",
        )
        raise ApiProblemError(
            403,
            "FORBIDDEN_STUDENT_SCOPE",
            title,
            detail,
            slug="forbidden-student-scope",
        )

    if tool_name in STUDENT_MUTATION_TOOLS and principal.must_set_password:
        title, detail = localized_error_text(
            "FORBIDDEN_STUDENT_SCOPE",
            language,
            "Forbidden",
            "Please complete password setup before executing student mutations.",
        )
        raise ApiProblemError(
            403,
            "FORBIDDEN_STUDENT_SCOPE",
            title,
            detail,
            slug="forbidden-student-scope",
        )

    if principal.role == "ROLE_STUDENT" and tool_name in STUDENT_MUTATION_TOOLS:
        auto_enabled = (
            (await config_service.get_config()).student_auto_tools_enabled
            if student_auto_tools_enabled is None
            else student_auto_tools_enabled
        )
        if not auto_enabled:
            title, detail = localized_error_text(
                "FORBIDDEN_STUDENT_SCOPE",
                language,
                "Forbidden",
                "Autonomous student mutation tools are disabled by administrator.",
            )
            raise ApiProblemError(
                403,
                "FORBIDDEN_STUDENT_SCOPE",
                title,
                detail,
                slug="forbidden-student-scope",
            )

    bc = client or backend_client
    raw_token = principal.raw_token or ""
    links: list[dict[str, str]] = []

    if tool_name in STAFF_MUTATION_TOOLS and principal.role == "ROLE_STAFF":
        assigned_code = _parse_non_empty_str(principal.counter_code)
        if not assigned_code:
            title, detail = localized_error_text(
                "FORBIDDEN_COUNTER_SCOPE",
                language,
                "Counter scope forbidden",
                "Staff account does not have an assigned counter.",
            )
            raise ApiProblemError(
                403,
                "FORBIDDEN_COUNTER_SCOPE",
                title,
                detail,
                slug="forbidden-counter-scope",
            )
        param_ccode = _parse_non_empty_str(params.get("counterCode"))
        if param_ccode and param_ccode.upper() != assigned_code.upper():
            title, detail = localized_error_text(
                "FORBIDDEN_COUNTER_SCOPE",
                language,
                "Counter scope forbidden",
                f"Staff account is assigned to counter {assigned_code}.",
            )
            raise ApiProblemError(
                403,
                "FORBIDDEN_COUNTER_SCOPE",
                title,
                detail,
                slug="forbidden-counter-scope",
            )
        if hasattr(bc, "list_counters"):
            assigned_obj, _ = await _resolve_counter(
                bc,
                counter_id=None,
                counter_code=assigned_code,
                building_code=None,
                language=language,
            )
            assigned_id = _parse_positive_int(assigned_obj.get("id")) if assigned_obj else None
            param_cid = _parse_positive_int(params.get("counterId"))
            if assigned_id is None or (param_cid is not None and param_cid != assigned_id):
                title, detail = localized_error_text(
                    "FORBIDDEN_COUNTER_SCOPE",
                    language,
                    "Counter scope forbidden",
                    f"Staff account is assigned to counter {assigned_code}.",
                )
                raise ApiProblemError(
                    403,
                    "FORBIDDEN_COUNTER_SCOPE",
                    title,
                    detail,
                    slug="forbidden-counter-scope",
                )

    if tool_name == "create_hold_5m":
        counter_id = _parse_positive_int(params.get("counterId"))
        if counter_id is None:
            _raise_validation_error("counterId (> 0) is required.", language, "counterId")
        raw_batt = params.get("laptopBatteryPercent")
        batt_pct: int | None = None
        if raw_batt is not None:
            batt_pct = _parse_non_negative_int(raw_batt)
            if batt_pct is None or batt_pct > 100:
                _raise_validation_error(
                    "laptopBatteryPercent must be an integer between 0 and 100.",
                    language,
                    "laptopBatteryPercent",
                )
        raw_req_mins = params.get("requestedLoanMinutes")
        requested_loan_minutes: int | None = None
        if raw_req_mins is not None:
            max_loan_mins, _ = await _resolve_lending_policy(bc, language)
            requested_loan_minutes, req_err = _parse_requested_loan_minutes(
                raw_req_mins, max_minutes=max_loan_mins
            )
            if req_err is not None or requested_loan_minutes is None:
                _raise_validation_error(
                    req_err or "Invalid requestedLoanMinutes.",
                    language,
                    "requestedLoanMinutes",
                )
        create_kwargs: dict[str, Any] = {
            "counter_id": counter_id,
            "need_extension_cord": bool(params.get("needExtensionCord", False)),
            "laptop_battery_percent": batt_pct,
            "language": language,
        }
        if requested_loan_minutes is not None:
            create_kwargs["requested_loan_minutes"] = requested_loan_minutes
        result = await bc.create_hold(raw_token, **create_kwargs)
        links.append({"label": "100W Lending", "to": "/lending"})
        msg = _confirmed_message_hold(result, language)
        return result, ["lending"], links, msg

    if tool_name == "cancel_hold":
        hold_id = _parse_positive_int(params.get("holdId"))
        if hold_id is None:
            _raise_validation_error("holdId (> 0) is required.", language, "holdId")
        result = await bc.cancel_hold(raw_token, hold_id=hold_id, language=language)
        links.append({"label": "100W Lending", "to": "/lending"})
        msg = (
            "Hold cancelled."
            if language == "en"
            else ("予約をキャンセルしました。" if language == "ja" else "Đã hủy giữ pin thành công.")
        )
        return result, ["lending"], links, msg

    if tool_name == "check_in_desk":
        validated_checkin, err_msg, err_field = _validate_check_in_desk_args(params, require_desk_id=True)
        if err_msg is not None:
            _raise_validation_error(err_msg, language, err_field)
        result = await bc.check_in_desk(
            raw_token,
            desk_id=validated_checkin["deskId"],
            shift_code=validated_checkin.get("shiftCode"),
            port_count=validated_checkin["portCount"],
            language=language,
        )
        r_code = str(result.get("roomCode") or params.get("roomCode") or "")
        if r_code:
            b_code = extract_building_code_from_room(r_code)
            if b_code:
                links.append({"label": r_code, "to": f"/map/{b_code}/{r_code}"})
        msg = (
            f"Checked in at {result.get('deskCode', '')}."
            if language == "en"
            else (
                f"座席 {result.get('deskCode', '')} にチェックインしました。"
                if language == "ja"
                else f"Đã check-in bàn {result.get('deskCode', '')} thành công."
            )
        )
        return result, ["desk", "rooms"], links, msg

    if tool_name == "leave_desk":
        desk_id = _parse_positive_int(params.get("deskId"))
        if desk_id is None:
            _raise_validation_error("deskId (> 0) is required.", language, "deskId")
        raw_sid = params.get("sessionId")
        session_id: int | None = None
        if raw_sid is not None:
            session_id = _parse_positive_int(raw_sid)
            if session_id is None:
                _raise_validation_error("sessionId must be a positive integer.", language, "sessionId")
        result = await bc.leave_desk(
            raw_token,
            desk_id=desk_id,
            session_id=session_id,
            language=language,
        )
        msg = (
            "Left desk."
            if language == "en"
            else ("退席しました。" if language == "ja" else "Đã rời chỗ thành công.")
        )
        return result, ["desk", "rooms"], links, msg

    if tool_name == "extend_loan":
        loan_id = _parse_positive_int(params.get("loanId"))
        extend_minutes = _parse_positive_int(params.get("extendMinutes"))
        if loan_id is None or extend_minutes not in (30, 60):
            _raise_validation_error(
                "loanId (> 0) and extendMinutes (30 or 60) are required.",
                language,
                "loanId",
            )
        result = await bc.extend_loan(
            raw_token,
            loan_id=loan_id,
            extend_minutes=extend_minutes,
            language=language,
        )
        links.append({"label": "100W Lending", "to": "/lending"})
        msg = (
            f"Loan extended by {extend_minutes} minutes."
            if language == "en"
            else (
                f"貸出を{extend_minutes}分延長しました。"
                if language == "ja"
                else f"Đã gia hạn mượn pin thêm {extend_minutes} phút."
            )
        )
        return result, ["lending"], links, msg

    if tool_name == "report_desk_issue":
        validated_report, err_msg, err_field = _validate_report_desk_issue_args(params, require_desk_id=True)
        if err_msg is not None:
            _raise_validation_error(err_msg, language, err_field)
        result = await bc.report_desk_issue(
            raw_token,
            desk_id=validated_report["deskId"],
            reported_status=validated_report["reportedStatus"],
            note=validated_report.get("note"),
            language=language,
        )
        msg = (
            "Report submitted."
            if language == "en"
            else ("報告を送信しました。" if language == "ja" else "Đã gửi báo cáo tình trạng bàn.")
        )
        return result, ["desk", "rooms"], links, msg

    if tool_name == "staff_checkout":
        validated, err = _validate_staff_mutation_args(tool_name, params)
        counter_id = _parse_positive_int(params.get("counterId"))
        if err is not None:
            _raise_validation_error(err, language, "studentCodeOrQr")
        if counter_id is None:
            _raise_validation_error("counterId (> 0) is required for staff_checkout.", language, "counterId")
        checkout_kwargs: dict[str, Any] = {
            "student_code_or_qr": validated["studentCodeOrQr"],
            "counter_id": counter_id,
            "hold_id": validated.get("holdId"),
            "need_extension_cord": validated.get("needExtensionCord"),
            "language": language,
        }
        if validated.get("requestedLoanMinutes") is not None:
            checkout_kwargs["requested_loan_minutes"] = validated["requestedLoanMinutes"]
        result = await bc.staff_checkout(raw_token, **checkout_kwargs)
        links.append({"label": "Staff Terminal", "to": "/staff"})
        return result, ["lending"], links, "Battery checkout completed."

    if tool_name == "staff_return":
        validated, err = _validate_staff_mutation_args(tool_name, params)
        counter_id = _parse_positive_int(params.get("counterId"))
        if err is not None:
            _raise_validation_error(err, language, "loanId")
        if counter_id is None:
            _raise_validation_error("counterId (> 0) is required for staff_return.", language, "counterId")
        result = await bc.staff_return(
            raw_token,
            loan_id=validated["loanId"],
            counter_id=counter_id,
            condition_note=validated.get("conditionNote"),
            language=language,
        )
        links.append({"label": "Staff Terminal", "to": "/staff"})
        return result, ["lending"], links, "Battery return completed."

    if tool_name == "staff_swap":
        validated, err = _validate_staff_mutation_args(tool_name, params)
        counter_id = _parse_positive_int(params.get("counterId"))
        if err is not None:
            _raise_validation_error(err, language, "loanId")
        if counter_id is None:
            _raise_validation_error("counterId (> 0) is required for staff_swap.", language, "counterId")
        result = await bc.staff_swap(
            raw_token,
            loan_id=validated["loanId"],
            counter_id=counter_id,
            language=language,
        )
        links.append({"label": "Staff Terminal", "to": "/staff"})
        return result, ["lending"], links, "Battery swap completed."

    if tool_name == "staff_restock":
        validated, err = _validate_staff_mutation_args(tool_name, params)
        counter_id = _parse_positive_int(params.get("counterId"))
        if err is not None:
            _raise_validation_error(err, language, "addedBatteries")
        if counter_id is None:
            _raise_validation_error("counterId (> 0) is required for staff_restock.", language, "counterId")
        result = await bc.staff_restock(
            raw_token,
            counter_id=counter_id,
            added_batteries=validated.get("addedBatteries"),
            added_extension_cords=validated.get("addedExtensionCords"),
            language=language,
        )
        links.append({"label": "Staff Terminal", "to": "/staff"})
        return result, ["lending"], links, "Counter inventory restocked."

    if tool_name == "triage_admin_report":
        validated, err = _validate_admin_mutation_args(tool_name, params)
        if err is not None:
            _raise_validation_error(err, language, "reportId")
        result = await bc.triage_admin_report(
            raw_token,
            report_id=validated["reportId"],
            status=validated["status"],
            desk_status_action=validated.get("deskStatusAction"),
            resolution_note=validated.get("resolutionNote"),
            language=language,
        )
        links.append({"label": "Admin", "to": "/admin"})
        return result, ["desk", "rooms"], links, "Report triaged."

    if tool_name == "toggle_admin_building":
        validated, err = _validate_admin_mutation_args(tool_name, params)
        if err is not None:
            _raise_validation_error(err, language, "buildingCode")
        result = await bc.patch_admin_building(
            raw_token,
            building_code=validated["buildingCode"],
            power_link_enabled=validated["powerLinkEnabled"],
            language=language,
        )
        links.append({"label": "Admin", "to": "/admin"})
        return result, ["buildings", "rooms"], links, "Building status updated."

    raise ValueError(f"Unsupported confirmed tool: {tool_name}")


def _pending_summary_hold(
    counter_code: str,
    need_cord: bool,
    lang: str,
    requested_loan_minutes: int | None = None,
) -> str:
    if lang == "en":
        cord = " + extension cord" if need_cord else ""
        dur = f" ({requested_loan_minutes}m loan)" if requested_loan_minutes is not None else ""
        return f"Hold a 100W power bank{cord} at counter {counter_code} for 5 minutes{dur}"
    if lang == "ja":
        cord = "（延長コード付き）" if need_cord else ""
        dur = f"（貸出 {requested_loan_minutes} 分）" if requested_loan_minutes is not None else ""
        return f"カウンター {counter_code} で100Wバッテリー{cord}を5分間予約{dur}"
    cord = " + dây nối dài" if need_cord else ""
    dur = f" (mượn {requested_loan_minutes} phút)" if requested_loan_minutes is not None else ""
    return f"Giữ chỗ pin 100W{cord} tại quầy {counter_code} trong 5 phút{dur}"


_DEFAULT_MAX_LOAN_DURATION_MINUTES = 120
_DEFAULT_EXTENSION_WINDOW_MINUTES = 5
_MIN_LOAN_DURATION_MINUTES = 30
_MAX_LOAN_DURATION_UPPER_BOUND = 480


async def _resolve_lending_policy(bc: BackendClient, language: str) -> tuple[int, int]:
    max_duration = _DEFAULT_MAX_LOAN_DURATION_MINUTES
    ext_window = _DEFAULT_EXTENSION_WINDOW_MINUTES
    if hasattr(bc, "get_lending_policy"):
        try:
            policy = await bc.get_lending_policy(language=language)
            if isinstance(policy, dict):
                raw_max = _parse_positive_int(policy.get("maxLoanDurationMinutes"))
                if raw_max is not None and 60 <= raw_max <= _MAX_LOAN_DURATION_UPPER_BOUND:
                    max_duration = raw_max
                raw_ext = _parse_positive_int(policy.get("extensionWindowMinutes"))
                if raw_ext is not None and 1 <= raw_ext <= 30:
                    ext_window = raw_ext
        except BackendApiError:
            pass
    return max_duration, ext_window


def _parse_requested_loan_minutes(raw_value: Any, *, max_minutes: int) -> tuple[int | None, str | None]:
    if raw_value is None:
        return None, None
    parsed = _parse_positive_int(raw_value)
    if (
        parsed is None
        or parsed < _MIN_LOAN_DURATION_MINUTES
        or parsed > max_minutes
        or parsed % _MIN_LOAN_DURATION_MINUTES != 0
    ):
        return (
            None,
            f"requestedLoanMinutes must be a multiple of 30 between 30 and {max_minutes}.",
        )
    return parsed, None


def _check_extension_window(
    due_at_raw: str,
    *,
    extension_window_minutes: int,
    now: datetime | None = None,
) -> ToolOutcome | None:
    try:
        due_at = datetime.fromisoformat(due_at_raw.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    if due_at.tzinfo is None:
        due_at = due_at.replace(tzinfo=UTC)
    current = now or datetime.now(UTC)
    remaining = due_at - current
    if remaining > timedelta(minutes=extension_window_minutes):
        return ToolOutcome(
            output={
                "error": True,
                "code": "EXTENSION_WINDOW_NOT_OPEN",
                "extensionWindowMinutes": extension_window_minutes,
                "dueAt": due_at_raw,
                "detail": (
                    f"Loan extension opens only when <= {extension_window_minutes} minutes remain "
                    "before dueAt."
                ),
            },
            is_error=True,
            links=[{"label": "100W Lending", "to": "/lending"}],
        )
    return None


def _pending_summary_checkin(room_code: str | None, desk_code: str, lang: str) -> str:
    target = f"{room_code} / {desk_code}" if room_code else desk_code
    if lang == "en":
        return f"Check in to desk {target}"
    if lang == "ja":
        return f"座席 {target} にチェックイン"
    return f"Check-in bàn {target}"


def _pending_summary_extend(minutes: int, lang: str) -> str:
    if lang == "en":
        return f"Extend active battery loan by +{minutes} minutes"
    if lang == "ja":
        return f"貸出中のバッテリーを +{minutes} 分延長"
    return f"Gia hạn lượt mượn pin thêm +{minutes} phút"


def _pending_summary_cancel_hold(pickup_code: str, lang: str) -> str:
    if lang == "en":
        return f"Cancel active hold {pickup_code}"
    if lang == "ja":
        return f"予約 {pickup_code} をキャンセル"
    return f"Hủy giữ chỗ pin {pickup_code}"


def _pending_summary_leave_desk(desk_label: str, lang: str) -> str:
    if lang == "en":
        return f"Leave active desk {desk_label}"
    if lang == "ja":
        return f"座席 {desk_label} を退席"
    return f"Rời bàn đang ngồi {desk_label}"


def _pending_summary_report(desk_code: str, status: str, lang: str) -> str:
    if lang == "en":
        return f"Report desk {desk_code} as {status}"
    if lang == "ja":
        return f"座席 {desk_code} を {status} として報告"
    return f"Báo cáo tình trạng bàn {desk_code}: {status}"


def _confirmed_message_hold(result: dict[str, Any], lang: str) -> str:
    code = result.get("pickupCode", "")
    counter = result.get("counterCode", "")
    if lang == "en":
        return f"Hold created at {counter}. Pickup code: {code}."
    if lang == "ja":
        return f"{counter} で予約を作成しました。受取コード: {code}"
    return f"Đã giữ pin tại quầy {counter}. Mã nhận: {code}."


async def read_current_config():
    return await config_service.get_config()
