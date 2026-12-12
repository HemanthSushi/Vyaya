"""Starter category definitions seeded once a user verifies their account.

Accounts are intentionally NOT pre-seeded so users create their own accounts.
"""

STANDARD_CATEGORIES: list[dict[str, str]] = [
    # Expense categories
    {"name": "Food & Dining", "emoji": "🍔", "type": "expense"},
    {"name": "Groceries", "emoji": "🛒", "type": "expense"},
    {"name": "Transport", "emoji": "🚕", "type": "expense"},
    {"name": "Bills & Utilities", "emoji": "💡", "type": "expense"},
    {"name": "Shopping", "emoji": "🛍️", "type": "expense"},
    {"name": "Health", "emoji": "🩺", "type": "expense"},
    {"name": "Pets", "emoji": "🐶", "type": "expense"},
    {"name": "Entertainment", "emoji": "🎬", "type": "expense"},
    {"name": "Travel", "emoji": "✈️", "type": "expense"},
    # Income categories
    {"name": "Salary", "emoji": "💼", "type": "income"},
    {"name": "Freelance", "emoji": "💻", "type": "income"},
    {"name": "Investments", "emoji": "📈", "type": "income"},
    {"name": "Gifts", "emoji": "🎁", "type": "income"},
]
