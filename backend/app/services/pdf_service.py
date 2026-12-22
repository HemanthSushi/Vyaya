import calendar
from collections import defaultdict
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from io import BytesIO
from pathlib import Path
from xml.sax.saxutils import escape

import redis.asyncio as aioredis
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    HRFlowable,
    Image,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)
from sqlalchemy import asc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.timezone import resolve_timezone
from app.models.enums import TransactionType
from app.models.transaction import Transaction
from app.models.user import User
from app.services.currency_service import get_exchange_rate, quantize_amount
from app.services.transaction_service import resolve_primary_secondary_amounts

_LOGO_PATH = Path(__file__).resolve().parent.parent / "assets" / "vyaya-logo.png"
_FONTS_DIR = Path(__file__).resolve().parent.parent / "assets" / "fonts"
_FONT_REGULAR_PATH = _FONTS_DIR / "DejaVuSans.ttf"
_FONT_BOLD_PATH = _FONTS_DIR / "DejaVuSans-Bold.ttf"

_PDF_FONT_REGULAR = "Helvetica"
_PDF_FONT_BOLD = "Helvetica-Bold"


def _ensure_pdf_fonts() -> tuple[str, str]:
    """Register bundled Unicode TrueType fonts once so ₹ and Unicode text render cleanly."""
    global _PDF_FONT_REGULAR, _PDF_FONT_BOLD
    if _PDF_FONT_REGULAR == "VyayaSans":
        return _PDF_FONT_REGULAR, _PDF_FONT_BOLD
    if _FONT_REGULAR_PATH.exists() and _FONT_BOLD_PATH.exists():
        registered = set(pdfmetrics.getRegisteredFontNames())
        if "VyayaSans" not in registered:
            pdfmetrics.registerFont(TTFont("VyayaSans", str(_FONT_REGULAR_PATH)))
        if "VyayaSans-Bold" not in registered:
            pdfmetrics.registerFont(TTFont("VyayaSans-Bold", str(_FONT_BOLD_PATH)))
        pdfmetrics.registerFontFamily(
            "VyayaSans",
            normal="VyayaSans",
            bold="VyayaSans-Bold",
        )
        _PDF_FONT_REGULAR = "VyayaSans"
        _PDF_FONT_BOLD = "VyayaSans-Bold"
    return _PDF_FONT_REGULAR, _PDF_FONT_BOLD

_INK = colors.HexColor("#18181B")
_MUTED = colors.HexColor("#71717A")
_SUBTLE = colors.HexColor("#A1A1AA")
_SURFACE = colors.HexColor("#F8F8FA")
_HEADER_BG = colors.HexColor("#F4F4F5")
_BORDER = colors.HexColor("#E4E4E7")
_EMERALD = colors.HexColor("#059669")


def _pdf_safe_text(value: str | None) -> str:
    """Normalize text for ReportLab Unicode fonts while preserving currency symbols & non-Latin text."""
    if not value:
        return ""
    cleaned = "".join(ch for ch in value if ch.isprintable() or ch.isspace())
    return " ".join(cleaned.split())


def _pdf_xml(value: str) -> str:
    """Escape XML special characters (&, <, >) before passing text to ReportLab Paragraph."""
    return escape(value)


def _draw_footer(canvas, doc) -> None:
    canvas.saveState()
    canvas.setStrokeColor(_BORDER)
    canvas.setLineWidth(0.5)
    canvas.line(14 * mm, 13 * mm, A4[0] - 14 * mm, 13 * mm)

    font_regular, _ = _ensure_pdf_fonts()
    canvas.setFont(font_regular, 7.5)
    canvas.setFillColor(_SUBTLE)
    canvas.drawString(
        14 * mm,
        8.5 * mm,
        "Vyaya by Studio HS  |  Amounts reflect exchange rates locked at transaction time",
    )
    canvas.drawRightString(A4[0] - 14 * mm, 8.5 * mm, f"Page {doc.page}")
    canvas.restoreState()


async def build_monthly_pdf_statement(
    db: AsyncSession,
    redis: aioredis.Redis,
    user: User,
    year: int,
    month: int,
    tz: str,
) -> tuple[bytes, str]:
    """Generate an editorial minimalist monthly PDF statement with Vyaya branding."""
    zone = resolve_timezone(tz)
    days_in_month = calendar.monthrange(year, month)[1]
    month_start_local = datetime.combine(date(year, month, 1), time.min, tzinfo=zone)
    month_end_local = month_start_local + timedelta(days=days_in_month)

    stmt = (
        select(Transaction)
        .options(
            selectinload(Transaction.category),
            selectinload(Transaction.account),
            selectinload(Transaction.to_account),
        )
        .where(
            Transaction.user_id == user.id,
            Transaction.transacted_at >= month_start_local.astimezone(UTC),
            Transaction.transacted_at < month_end_local.astimezone(UTC),
        )
        .order_by(asc(Transaction.transacted_at), asc(Transaction.created_at))
    )
    rows = list((await db.scalars(stmt)).all())

    total_spent = Decimal("0.00")
    total_spent_sec = Decimal("0.00")
    total_income = Decimal("0.00")
    total_income_sec = Decimal("0.00")
    expense_count = 0
    income_count = 0
    category_totals: dict[str, tuple[int, Decimal]] = defaultdict(
        lambda: (0, Decimal("0.00"))
    )

    font_regular, font_bold = _ensure_pdf_fonts()
    styles = getSampleStyleSheet()
    cell_style = ParagraphStyle(
        "LedgerCell",
        parent=styles["Normal"],
        fontName=font_regular,
        fontSize=8.5,
        leading=11,
        textColor=_INK,
    )
    cell_muted = ParagraphStyle(
        "LedgerCellMuted",
        parent=cell_style,
        textColor=_MUTED,
    )
    cell_right = ParagraphStyle(
        "LedgerRight",
        parent=cell_style,
        alignment=TA_RIGHT,
        fontName=font_bold,
    )
    cell_right_income = ParagraphStyle(
        "LedgerRightIncome",
        parent=cell_right,
        textColor=_EMERALD,
    )
    cell_right_sec = ParagraphStyle(
        "LedgerRightSec",
        parent=cell_style,
        alignment=TA_RIGHT,
        textColor=_MUTED,
    )

    ledger_rows: list[list[object]] = [
        [
            "DATE",
            "CATEGORY",
            "ACCOUNT",
            "NOTE",
            "TYPE",
            user.primary_currency,
            user.secondary_currency,
        ]
    ]
    income_row_indices: list[int] = []

    sec_rate_cache: dict[tuple[str, str], Decimal] = {}

    for row in rows:
        p_amt, p_curr, s_amt, s_curr = await resolve_primary_secondary_amounts(
            db, redis, row, user
        )
        is_transfer = row.type == TransactionType.TRANSFER
        if is_transfer:
            src_name = _pdf_safe_text(row.account.name) if row.account else "Account"
            dst_name = _pdf_safe_text(row.to_account.name) if row.to_account else "Account"
            cat_name = "Transfer"
            acc_name = f"{src_name} -> {dst_name}"
        else:
            cat_name = _pdf_safe_text(row.category.name) if row.category else "Category"
            acc_name = _pdf_safe_text(row.account.name) if row.account else "—"
        note_text = _pdf_safe_text(row.note) or "—"
        if len(note_text) > 34:
            note_text = f"{note_text[:31]}..."

        if s_curr == user.secondary_currency:
            summary_sec_amt = s_amt
        else:
            pair = (user.primary_currency, user.secondary_currency)
            if pair not in sec_rate_cache:
                sec_rate_cache[pair] = (
                    await get_exchange_rate(
                        db, redis, user.primary_currency, user.secondary_currency
                    )
                ).rate
            summary_sec_amt = quantize_amount(p_amt * sec_rate_cache[pair], 2)

        is_income = row.type == TransactionType.INCOME
        if is_income:
            total_income += p_amt
            total_income_sec += summary_sec_amt
            income_count += 1
        elif not is_transfer:
            total_spent += p_amt
            total_spent_sec += summary_sec_amt
            expense_count += 1
            prev_cnt, prev_sum = category_totals[cat_name]
            category_totals[cat_name] = (prev_cnt + 1, prev_sum + p_amt)

        local_dt = row.transacted_at.astimezone(zone)
        sign = "" if is_transfer else ("+" if is_income else "-")
        row_idx = len(ledger_rows)
        if is_income:
            income_row_indices.append(row_idx)

        ledger_rows.append(
            [
                Paragraph(local_dt.strftime("%d %b, %I:%M %p").lstrip("0"), cell_muted),
                Paragraph(_pdf_xml(cat_name), cell_style),
                Paragraph(_pdf_xml(acc_name), cell_muted),
                Paragraph(_pdf_xml(note_text), cell_muted),
                Paragraph(
                    row.type.value.title(),
                    ParagraphStyle(
                        "TypeTag",
                        parent=cell_style,
                        textColor=_EMERALD if is_income else _MUTED,
                        fontName=font_bold if is_income else font_regular,
                    ),
                ),
                Paragraph(
                    f"{sign}{p_curr} {p_amt:,.2f}",
                    cell_right_income if is_income else (cell_right_sec if is_transfer else cell_right),
                ),
                Paragraph(f"{s_curr} {s_amt:,.2f}", cell_right_sec),
            ]
        )

    net_amount = quantize_amount(total_income - total_spent, 2)
    month_title = month_start_local.strftime("%B %Y")
    generated_label = datetime.now(zone).strftime("%d %b %Y").lstrip("0")
    filename = f"vyaya-statement-{year}-{month:02d}.pdf"

    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=14 * mm,
        rightMargin=14 * mm,
        topMargin=14 * mm,
        bottomMargin=18 * mm,
        title=f"Vyaya Statement - {month_title}",
        author="Studio HS",
    )

    elements: list[object] = []

    # 1. Branded Header (Vyaya logo + title on left, period & user metadata on right)
    title_style = ParagraphStyle(
        "BrandTitle",
        parent=styles["Heading1"],
        fontName=font_bold,
        fontSize=15,
        leading=18,
        textColor=_INK,
        spaceAfter=1,
    )
    sub_style = ParagraphStyle(
        "BrandSub",
        parent=styles["Normal"],
        fontName=font_regular,
        fontSize=8.5,
        leading=12,
        textColor=_MUTED,
    )
    meta_right_title = ParagraphStyle(
        "MetaRightTitle",
        parent=styles["Normal"],
        alignment=TA_RIGHT,
        fontName=font_bold,
        fontSize=11,
        leading=14,
        textColor=_INK,
    )
    meta_right_sub = ParagraphStyle(
        "MetaRightSub",
        parent=sub_style,
        alignment=TA_RIGHT,
    )

    logo_cell: object = ""
    if _LOGO_PATH.exists():
        logo_cell = Image(str(_LOGO_PATH), width=14 * mm, height=14 * mm)

    header_table = Table(
        [
            [
                logo_cell,
                [
                    Paragraph("Monthly Statement", title_style),
                    Paragraph(
                        f"{_pdf_xml(_pdf_safe_text(user.fullname))} (@{_pdf_xml(_pdf_safe_text(user.username))})",
                        sub_style,
                    ),
                ],
                [
                    Paragraph(month_title, meta_right_title),
                    Paragraph(
                        f"{user.primary_currency} / {user.secondary_currency} · Issued {generated_label}",
                        meta_right_sub,
                    ),
                ],
            ]
        ],
        colWidths=[17 * mm, 87 * mm, 78 * mm],
    )
    header_table.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                ("TOPPADDING", (0, 0), (-1, -1), 0),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
            ]
        )
    )
    elements.append(header_table)
    elements.append(Spacer(1, 5 * mm))
    elements.append(HRFlowable(width="100%", thickness=0.75, color=_BORDER))
    elements.append(Spacer(1, 5 * mm))

    # 2. Four-Card Executive Summary Grid
    card_label = ParagraphStyle(
        "CardLabel",
        parent=styles["Normal"],
        fontName=font_bold,
        fontSize=7,
        leading=9,
        textColor=_MUTED,
        alignment=TA_LEFT,
    )
    card_val = ParagraphStyle(
        "CardValue",
        parent=styles["Normal"],
        fontName=font_bold,
        fontSize=11.5,
        leading=15,
        textColor=_INK,
    )
    card_val_income = ParagraphStyle(
        "CardValueIncome",
        parent=card_val,
        textColor=_EMERALD,
    )
    card_sub = ParagraphStyle(
        "CardSub",
        parent=styles["Normal"],
        fontName=font_regular,
        fontSize=7.5,
        leading=10,
        textColor=_SUBTLE,
    )

    net_prefix = "+" if net_amount > 0 else ""
    summary_cards = Table(
        [
            [
                [
                    Paragraph("TOTAL SPENT", card_label),
                    Spacer(1, 2),
                    Paragraph(
                        f"{user.primary_currency} {quantize_amount(total_spent, 2):,.2f}",
                        card_val,
                    ),
                    Paragraph(
                        f"approx. {user.secondary_currency} {quantize_amount(total_spent_sec, 2):,.2f}",
                        card_sub,
                    ),
                ],
                "",
                [
                    Paragraph("TOTAL INCOME", card_label),
                    Spacer(1, 2),
                    Paragraph(
                        f"+{user.primary_currency} {quantize_amount(total_income, 2):,.2f}",
                        card_val_income,
                    ),
                    Paragraph(
                        f"approx. {user.secondary_currency} {quantize_amount(total_income_sec, 2):,.2f}",
                        card_sub,
                    ),
                ],
                "",
                [
                    Paragraph("NET CASHFLOW", card_label),
                    Spacer(1, 2),
                    Paragraph(
                        f"{net_prefix}{user.primary_currency} {net_amount:,.2f}",
                        card_val_income if net_amount >= 0 else card_val,
                    ),
                    Paragraph("Income minus expenses", card_sub),
                ],
                "",
                [
                    Paragraph("ENTRIES", card_label),
                    Spacer(1, 2),
                    Paragraph(f"{len(rows)}", card_val),
                    Paragraph(
                        f"{expense_count} exp · {income_count} inc",
                        card_sub,
                    ),
                ],
            ]
        ],
        colWidths=[43 * mm, 3 * mm, 43 * mm, 3 * mm, 43 * mm, 3 * mm, 44 * mm],
    )
    card_cols = [0, 2, 4, 6]
    card_styles: list[tuple[object, ...]] = [
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 0),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
    ]
    for col_idx in card_cols:
        card_styles.extend(
            [
                ("BACKGROUND", (col_idx, 0), (col_idx, 0), _SURFACE),
                ("BOX", (col_idx, 0), (col_idx, 0), 0.6, _BORDER),
                ("LEFTPADDING", (col_idx, 0), (col_idx, 0), 8),
                ("RIGHTPADDING", (col_idx, 0), (col_idx, 0), 8),
                ("TOPPADDING", (col_idx, 0), (col_idx, 0), 8),
                ("BOTTOMPADDING", (col_idx, 0), (col_idx, 0), 8),
            ]
        )
    summary_cards.setStyle(TableStyle(card_styles))
    elements.append(summary_cards)
    elements.append(Spacer(1, 6 * mm))

    section_heading = ParagraphStyle(
        "SectionHeading",
        parent=styles["Normal"],
        fontName=font_bold,
        fontSize=8,
        leading=10,
        textColor=_MUTED,
        spaceAfter=4,
    )

    # 3. Spending by Category Breakdown (when expenses exist)
    if category_totals:
        elements.append(Paragraph("SPENDING BY CATEGORY", section_heading))
        cat_rows: list[list[object]] = [
            ["CATEGORY", "ENTRIES", "SHARE", f"TOTAL ({user.primary_currency})"]
        ]
        sorted_cats = sorted(
            category_totals.items(), key=lambda kv: kv[1][1], reverse=True
        )
        for cat_name, (cnt, cat_sum) in sorted_cats:
            share = (
                float((cat_sum / total_spent) * Decimal(100))
                if total_spent > 0
                else 0.0
            )
            cat_rows.append(
                [
                    Paragraph(_pdf_xml(cat_name), cell_style),
                    Paragraph(f"{cnt}", cell_muted),
                    Paragraph(f"{share:.1f}%", cell_muted),
                    Paragraph(f"{user.primary_currency} {cat_sum:,.2f}", cell_right),
                ]
            )
        cat_table = Table(
            cat_rows,
            colWidths=[92 * mm, 24 * mm, 22 * mm, 44 * mm],
        )
        cat_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), _HEADER_BG),
                    ("TEXTCOLOR", (0, 0), (-1, 0), _MUTED),
                    ("FONTNAME", (0, 0), (-1, 0), font_bold),
                    ("FONTSIZE", (0, 0), (-1, 0), 7.5),
                    ("ALIGN", (3, 0), (3, -1), "RIGHT"),
                    ("LINEBELOW", (0, 0), (-1, 0), 0.75, _BORDER),
                    ("LINEBELOW", (0, 1), (-1, -1), 0.4, _HEADER_BG),
                    ("TOPPADDING", (0, 0), (-1, -1), 5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                    ("LEFTPADDING", (0, 0), (-1, -1), 6),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ]
            )
        )
        elements.append(cat_table)
        elements.append(Spacer(1, 6 * mm))

    # 4. Transaction Ledger
    elements.append(Paragraph("TRANSACTION LEDGER", section_heading))

    if len(ledger_rows) == 1:
        elements.append(
            Paragraph(
                f"No transactions recorded during {month_title}.",
                sub_style,
            )
        )
    else:
        tx_table = Table(
            ledger_rows,
            colWidths=[30 * mm, 30 * mm, 22 * mm, 36 * mm, 16 * mm, 26 * mm, 22 * mm],
            repeatRows=1,
        )
        tx_styles: list[tuple[object, ...]] = [
            ("BACKGROUND", (0, 0), (-1, 0), _HEADER_BG),
            ("TEXTCOLOR", (0, 0), (-1, 0), _MUTED),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, 0), 7.5),
            ("ALIGN", (5, 0), (6, -1), "RIGHT"),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("LINEBELOW", (0, 0), (-1, 0), 0.8, _BORDER),
            ("LINEBELOW", (0, 1), (-1, -1), 0.4, _HEADER_BG),
            ("TOPPADDING", (0, 0), (-1, -1), 6),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ("LEFTPADDING", (0, 0), (-1, -1), 5),
            ("RIGHTPADDING", (0, 0), (-1, -1), 5),
        ]
        for idx in range(1, len(ledger_rows)):
            if idx % 2 == 0:
                tx_styles.append(("BACKGROUND", (0, idx), (-1, idx), _SURFACE))
        tx_table.setStyle(TableStyle(tx_styles))
        elements.append(tx_table)

    doc.build(elements, onFirstPage=_draw_footer, onLaterPages=_draw_footer)
    return buffer.getvalue(), filename
