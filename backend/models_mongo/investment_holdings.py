from datetime import datetime
from typing import Optional

from beanie import Document
from pymongo import IndexModel


class InvestmentHoldingDocument(Document):
    """A standalone investment (mutual fund, FD, RD, ...) shown on the Investments page.

    Mongo-only collection. Cash flow comes from existing transactions on `funding_account_id`
    whose description contains `link_pattern` (case-insensitive), optionally from `start_date`:
    expense = money invested, income = money redeemed/matured. Without a link_pattern the
    manual `invested_amount` is used instead.
    """
    id: str
    user_id: str
    name: str
    holding_type: str  # ppf | epf | eps | mutual_fund | fixed_deposit | recurring_deposit | stocks | insurance | bonds | other
    institution: Optional[str] = None
    funding_account_id: str
    link_pattern: Optional[str] = None
    # Match link_pattern on every account, not only funding_account_id (e.g. crypto bought from several banks).
    link_any_account: bool = False
    # Optional: holding mirrors a balance-tracked account (e.g. PPF). Invested = transfers into it,
    # redeemed = transfers out, value = its live balance. That account then leaves the Group A table.
    tracked_account_id: Optional[str] = None
    start_date: Optional[datetime] = None
    invested_amount: Optional[float] = None
    current_value: Optional[float] = None
    current_value_as_of: Optional[datetime] = None
    maturity_amount: Optional[float] = None
    maturity_date: Optional[datetime] = None
    installment_amount: Optional[float] = None
    interest_rate: Optional[float] = None
    status: str = "active"  # active | closed
    notes: Optional[str] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    class Settings:
        name = "investment_holdings"
        indexes = [
            IndexModel([("user_id", 1), ("status", 1)]),
            IndexModel([("user_id", 1), ("funding_account_id", 1)]),
        ]
