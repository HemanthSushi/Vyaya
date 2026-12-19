"""Seed a verified Vyaya demo account with 160 days of realistic transactions (7-10/day).

Usage (from /backend):
    .\\.venv\\Scripts\\python.exe -m scripts.seed_demo
"""

from __future__ import annotations

import argparse
import asyncio
import random
from datetime import UTC, date, datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import delete, func, or_, select

from app.core.config import settings
from app.core.constants import STANDARD_CATEGORIES
from app.core.database import AsyncSessionLocal, engine
from app.core.security import hash_password
from app.models.account import Account
from app.models.category import Category
from app.models.enums import AccountType, TransactionType
from app.models.transaction import Transaction
from app.models.user import User

DEMO_USERNAME = "vyaya_demo"
DEMO_PASSWORD = "VyayaDemo@2026"
DEMO_FULLNAME = "Aarav Sharma"
DEMO_EMAIL = "demo@vyaya.app"
DEMO_MOBILE = "+919876543210"
DEMO_DAYS = 160
DEMO_TZ = ZoneInfo("Asia/Kolkata")

EXPENSE_BLUEPRINTS: dict[str, tuple[int, int, list[str]]] = {
    "Food & Dining": (
        90,
        1450,
        ["Morning espresso", "Lunch bowl", "Filter coffee", "Dinner with friends", "Chai & snacks", "Quick bite"],
    ),
    "Groceries": (
        180,
        2400,
        ["Fresh produce", "Milk & bread", "Weekly staples", "Fruits & veggies", "Pantry refill"],
    ),
    "Transport": (
        45,
        680,
        ["Metro ride", "Auto fare", "Cab to office", "Fuel top-up", "Parking fee"],
    ),
    "Bills & Utilities": (
        299,
        2850,
        ["Mobile recharge", "Fiber internet", "Electricity bill", "Cloud storage", "Water bill"],
    ),
    "Shopping": (
        350,
        3900,
        ["Everyday essentials", "Home goods", "Books", "Apparel", "Gadget cable"],
    ),
    "Health": (
        160,
        1900,
        ["Pharmacy", "Vitamins", "Lab checkup", "Gym smoothie"],
    ),
    "Pets": (
        220,
        1400,
        ["Dog treats", "Pet food", "Grooming", "Chew toy"],
    ),
    "Entertainment": (
        149,
        1250,
        ["Movie tickets", "Streaming pass", "Music subscription", "Weekend arcade"],
    ),
    "Travel": (
        650,
        5400,
        ["Train ticket", "Highway toll", "Weekend stay deposit", "Airport cab"],
    ),
}

INCOME_NOTES: dict[str, list[str]] = {
    "Salary": ["Monthly salary credit"],
    "Freelance": ["UI consulting milestone", "Design sprint payout", "Weekend advisory"],
    "Investments": ["Dividend payout", "Mutual fund redemption", "Interest credit"],
    "Gifts": ["Family gift", "Festival shagun", "Cashback reward"],
}


def _quantize(val: Decimal, places: int) -> Decimal:
    fmt = "0." + ("0" * places)
    return val.quantize(Decimal(fmt), rounding=ROUND_HALF_UP)


async def seed_demo_account(*, allow_production: bool = False) -> dict[str, int | str]:
    if settings.is_production and not allow_production:
        raise RuntimeError(
            "Refusing to seed demo credentials into a production database without --allow-production."
        )

    rng = random.Random(20261213)
    now_local = datetime.now(DEMO_TZ)
    today_local = now_local.date()

    async with AsyncSessionLocal() as db:
        # Remove any existing demo user cleanly so re-running is idempotent
        existing_users = list(
            (
                await db.scalars(
                    select(User).where(
                        or_(
                            User.username == DEMO_USERNAME,
                            User.email == DEMO_EMAIL,
                            User.mobile_number == DEMO_MOBILE,
                        )
                    )
                )
            ).all()
        )
        for existing in existing_users:
            await db.execute(delete(Transaction).where(Transaction.user_id == existing.id))
            await db.execute(delete(Account).where(Account.user_id == existing.id))
            await db.execute(delete(Category).where(Category.user_id == existing.id))
            await db.execute(delete(User).where(User.id == existing.id))
        await db.flush()

        user = User(
            username=DEMO_USERNAME,
            fullname=DEMO_FULLNAME,
            email=DEMO_EMAIL,
            mobile_number=DEMO_MOBILE,
            password_hash=hash_password(DEMO_PASSWORD),
            is_verified=True,
            primary_currency="INR",
            secondary_currency="USD",
            last_login_at=now_local.astimezone(UTC),
        )
        db.add(user)
        await db.flush()

        accounts = [
            Account(
                user_id=user.id,
                name="HDFC Bank",
                type=AccountType.BANK,
                icon="🏦",
                initial_balance=Decimal("125000.00"),
                is_default=True,
            ),
            Account(
                user_id=user.id,
                name="Credit Card",
                type=AccountType.CARD,
                icon="💳",
                initial_balance=Decimal("45000.00"),
            ),
            Account(
                user_id=user.id,
                name="UPI Wallet",
                type=AccountType.WALLET,
                icon="📱",
                initial_balance=Decimal("18000.00"),
            ),
            Account(
                user_id=user.id,
                name="Cash",
                type=AccountType.CASH,
                icon="💵",
                initial_balance=Decimal("7500.00"),
            ),
        ]
        db.add_all(accounts)

        categories = [
            Category(
                user_id=user.id,
                name=item["name"],
                emoji=item["emoji"],
                type=TransactionType(item["type"]),
            )
            for item in STANDARD_CATEGORIES
        ]
        db.add_all(categories)
        await db.flush()

        expense_cats = [c for c in categories if c.type == TransactionType.EXPENSE]
        income_cats = {c.name: c for c in categories if c.type == TransactionType.INCOME}
        bank_account = accounts[0]
        spending_accounts = accounts

        # Weight daily expenses toward frequent everyday categories
        weighted_expense_cats: list[Category] = []
        weights = {
            "Food & Dining": 5,
            "Groceries": 3,
            "Transport": 4,
            "Bills & Utilities": 2,
            "Shopping": 2,
            "Health": 1,
            "Pets": 1,
            "Entertainment": 2,
            "Travel": 1,
        }
        for cat in expense_cats:
            weighted_expense_cats.extend([cat] * weights.get(cat.name, 1))

        tx_objects: list[Transaction] = []
        start_day: date = today_local - timedelta(days=DEMO_DAYS - 1)

        for day_offset in range(DEMO_DAYS):
            current_day = start_day + timedelta(days=day_offset)
            # Slight daily INR->USD rate drift around 0.01190 USD per INR
            daily_rate = _quantize(
                Decimal("0.01188") + Decimal(str(rng.uniform(-0.00022, 0.00022))),
                8,
            )

            target_count = rng.randint(7, 10)
            max_minutes = (
                max(target_count + 10, now_local.hour * 60 + now_local.minute - 2)
                if current_day == today_local
                else 22 * 60 + 45
            )
            min_minutes = 7 * 60 + 15 if max_minutes > 8 * 60 else 0
            chosen_minutes = sorted(
                rng.sample(range(min_minutes, max(min_minutes + target_count, max_minutes)), target_count)
            )

            for slot_idx, minute_of_day in enumerate(chosen_minutes):
                hr, mn = divmod(minute_of_day, 60)
                local_dt = datetime.combine(
                    current_day,
                    time(hour=hr, minute=mn, second=rng.randint(0, 59)),
                    tzinfo=DEMO_TZ,
                )

                # Monthly Salary on the 1st, plus occasional Freelance/Investments/Gifts
                is_salary_slot = current_day.day == 1 and slot_idx == 0
                is_extra_income = (
                    not is_salary_slot
                    and slot_idx == target_count - 1
                    and rng.random() < 0.09
                )

                if is_salary_slot:
                    cat = income_cats["Salary"]
                    acc = bank_account
                    tx_type = TransactionType.INCOME
                    base_amt = Decimal("85000.00")
                    note: str | None = INCOME_NOTES["Salary"][0]
                elif is_extra_income:
                    inc_name = rng.choice(["Freelance", "Investments", "Gifts"])
                    cat = income_cats[inc_name]
                    acc = bank_account
                    tx_type = TransactionType.INCOME
                    raw_val = rng.randint(1500, 14500)
                    base_amt = _quantize(Decimal(raw_val), 2)
                    note = rng.choice(INCOME_NOTES[inc_name])
                else:
                    cat = rng.choice(weighted_expense_cats)
                    acc = rng.choice(spending_accounts)
                    tx_type = TransactionType.EXPENSE
                    lo, hi, notes_pool = EXPENSE_BLUEPRINTS.get(
                        cat.name, (100, 1000, ["Daily expense"])
                    )
                    rupees = rng.randint(lo, hi)
                    paise = rng.choice([0, 0, 0, 25, 50, 75])
                    base_amt = _quantize(Decimal(f"{rupees}.{paise:02d}"), 2)
                    note = rng.choice(notes_pool) if rng.random() < 0.72 else None

                converted_amt = _quantize(base_amt * daily_rate, 4)

                tx_objects.append(
                    Transaction(
                        user_id=user.id,
                        account_id=acc.id,
                        category_id=cat.id,
                        type=tx_type,
                        base_amount=base_amt,
                        base_currency="INR",
                        converted_amount=converted_amt,
                        secondary_currency="USD",
                        exchange_rate_used=daily_rate,
                        note=note,
                        transacted_at=local_dt.astimezone(UTC),
                    )
                )

        db.add_all(tx_objects)
        await db.commit()

        distinct_days = await db.scalar(
            select(func.count(func.distinct(func.date(Transaction.transacted_at)))).where(
                Transaction.user_id == user.id
            )
        )
        total_tx = await db.scalar(
            select(func.count(Transaction.id)).where(Transaction.user_id == user.id)
        )

    return {
        "username": DEMO_USERNAME,
        "password": DEMO_PASSWORD,
        "days_seeded": DEMO_DAYS,
        "distinct_utc_days": int(distinct_days or 0),
        "total_transactions": int(total_tx or 0),
    }


async def _main() -> None:
    parser = argparse.ArgumentParser(description="Seed local/dev Vyaya demo account.")
    parser.add_argument(
        "--allow-production",
        action="store_true",
        help="Explicitly override the production environment safety block.",
    )
    args = parser.parse_args()
    try:
        summary = await seed_demo_account(allow_production=args.allow_production)
        print("Seeded Vyaya demo account:")
        for key, val in summary.items():
            print(f"  {key}: {val}")
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(_main())
