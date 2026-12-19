from datetime import UTC, date, datetime
from decimal import Decimal
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import pytest
from fastapi import HTTPException

from app.core.config import settings
from app.core.timezone import resolve_timezone
from app.models.enums import TransactionType
from app.services.analytics_service import _period_windows
from app.services.currency_service import quantize_amount
from app.services.pdf_service import build_monthly_pdf_statement
from app.services.transaction_service import _format_day_label, _infer_target_currency


def test_resolve_timezone_valid_and_invalid() -> None:
    assert resolve_timezone("Asia/Kolkata") == ZoneInfo("Asia/Kolkata")
    assert resolve_timezone("Asia/Calcutta").key == "Asia/Kolkata"
    assert resolve_timezone(None) == ZoneInfo("UTC")
    with pytest.raises(HTTPException):
        resolve_timezone("Invalid/Timezone_Name")


def test_quantize_amount_rounding() -> None:
    assert quantize_amount(Decimal("12.345"), 2) == Decimal("12.35")
    assert quantize_amount(Decimal("84.12345"), 4) == Decimal("84.1235")


def test_infer_target_currency_with_swap() -> None:
    user = SimpleNamespace(primary_currency="INR", secondary_currency="USD")
    assert _infer_target_currency("INR", None, user) == "USD"  # type: ignore[arg-type]
    assert _infer_target_currency("USD", None, user) == "INR"  # type: ignore[arg-type]
    assert _infer_target_currency("EUR", "GBP", user) == "GBP"  # type: ignore[arg-type]


def test_format_day_label() -> None:
    today = date(2026, 12, 12)
    assert _format_day_label(today, today) == "Today"
    assert _format_day_label(date(2026, 12, 11), today) == "Yesterday"
    assert _format_day_label(date(2026, 12, 9), today) == "Wed, Dec 9"
    assert _format_day_label(date(2025, 12, 9), today) == "Tue, Dec 9, 2025"


def test_analytics_period_windows() -> None:
    zone = ZoneInfo("Asia/Kolkata")
    curr_start, curr_end, prev_start, prev_end, elapsed_week, week_buckets, label, _, _ = (
        _period_windows("week", zone, offset=0)
    )
    assert len(week_buckets) == 7
    assert (curr_end - curr_start).days == 7
    assert prev_start < curr_start
    assert prev_end <= curr_start
    assert 1 <= elapsed_week <= 7
    assert label == "This week"

    _, _, _, _, elapsed_past_week, past_week_buckets, past_label, _, _ = _period_windows(
        "week", zone, offset=-1
    )
    assert len(past_week_buckets) == 7
    assert elapsed_past_week == 7
    assert "–" in past_label

    _, _, _, _, elapsed_year, year_buckets, _, _, _ = _period_windows(
        "year", zone, offset=0
    )
    assert len(year_buckets) == 12
    assert 1 <= elapsed_year <= 12


@pytest.mark.asyncio
async def test_build_monthly_pdf_statement_with_ampersand_and_logo() -> None:
    user = SimpleNamespace(
        id="user-1",
        username="hemanth_sushi",
        fullname="Hemanth Sushi",
        primary_currency="INR",
        secondary_currency="USD",
    )
    rows = [
        SimpleNamespace(
            type=TransactionType.INCOME,
            base_amount=Decimal("18000.00"),
            base_currency="INR",
            converted_amount=Decimal("194.76"),
            secondary_currency="USD",
            note=None,
            transacted_at=datetime(2026, 12, 12, 16, 30, tzinfo=UTC),
            category=SimpleNamespace(name="Salary"),
            account=SimpleNamespace(name="SBI"),
        ),
        SimpleNamespace(
            type=TransactionType.EXPENSE,
            base_amount=Decimal("1500.00"),
            base_currency="INR",
            converted_amount=Decimal("16.23"),
            secondary_currency="USD",
            note="Internet & power",
            transacted_at=datetime(2026, 12, 12, 16, 35, tzinfo=UTC),
            category=SimpleNamespace(name="Bills & Utilities"),
            account=SimpleNamespace(name="SBI"),
        ),
    ]

    class FakeResult:
        def __init__(self, items):
            self._items = items

        def all(self):
            return self._items

    class FakeSession:
        async def scalars(self, stmt):
            return FakeResult(rows)

    pdf_bytes, filename = await build_monthly_pdf_statement(
        db=FakeSession(),  # type: ignore[arg-type]
        redis=None,  # type: ignore[arg-type]
        user=user,  # type: ignore[arg-type]
        year=2026,
        month=12,
        tz="Asia/Kolkata",
    )
    assert filename == "vyaya-statement-2026-12.pdf"
    assert pdf_bytes.startswith(b"%PDF-")
    assert len(pdf_bytes) > 2000


@pytest.mark.asyncio
async def test_seed_demo_refuses_production_without_flag(monkeypatch: pytest.MonkeyPatch) -> None:
    from scripts.seed_demo import seed_demo_account

    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    with pytest.raises(RuntimeError, match="production"):
        await seed_demo_account()
