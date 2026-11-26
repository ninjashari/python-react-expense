from pydantic import BaseModel
from datetime import date as DateType
from typing import Optional, List
from enum import Enum
import uuid


class InvestmentDirection(str, Enum):
    invested = "invested"
    withdrawn = "withdrawn"
    both = "both"


class InvestmentAccountSummary(BaseModel):
    id: uuid.UUID
    name: str
    type: str
    balance: float
    interest_rate: Optional[float] = None
    status: str
    opening_date: Optional[DateType] = None
    net_invested: float
    implied_gain_loss: float


class GroupATotals(BaseModel):
    total_balance: float
    total_net_invested: float
    total_implied_gain_loss: float


class GroupASummary(BaseModel):
    accounts: List[InvestmentAccountSummary]
    totals: GroupATotals


class InvestmentCategorySummary(BaseModel):
    id: uuid.UUID
    name: str
    color: str
    period_invested: float
    period_withdrawn: float
    lifetime_invested: float
    lifetime_withdrawn: float
    transaction_count: int
    # Running-principal replay results — see services/investment_service.py for the algorithm.
    # Always lifetime figures, unaffected by the start_date/end_date view filter.
    running_principal: float
    realized_gain_loss: float


class GroupBAccountSummary(BaseModel):
    account_id: uuid.UUID
    account_name: str
    account_type: str
    period_invested: float
    period_withdrawn: float
    lifetime_invested: float
    lifetime_withdrawn: float
    transaction_count: int


class GroupBTotals(BaseModel):
    period_invested: float
    period_withdrawn: float
    period_net: float
    lifetime_invested: float
    lifetime_withdrawn: float
    total_running_principal: float
    total_realized_gain_loss: float


class GroupBSummary(BaseModel):
    categories: List[InvestmentCategorySummary]
    accounts: List[GroupBAccountSummary]
    totals: GroupBTotals


HOLDING_TYPES = ("ppf", "epf", "eps", "mutual_fund", "fixed_deposit", "recurring_deposit", "stocks", "insurance", "bonds", "other")


class HoldingBase(BaseModel):
    name: str
    holding_type: str = "other"
    institution: Optional[str] = None
    funding_account_id: uuid.UUID
    link_pattern: Optional[str] = None
    link_any_account: bool = False
    tracked_account_id: Optional[uuid.UUID] = None
    start_date: Optional[DateType] = None
    invested_amount: Optional[float] = None
    current_value: Optional[float] = None
    current_value_as_of: Optional[DateType] = None
    maturity_amount: Optional[float] = None
    maturity_date: Optional[DateType] = None
    installment_amount: Optional[float] = None
    interest_rate: Optional[float] = None
    status: str = "active"
    notes: Optional[str] = None


class HoldingCreate(HoldingBase):
    pass


class HoldingUpdate(HoldingBase):
    pass


class HoldingSummary(HoldingBase):
    id: uuid.UUID
    funding_account_name: str
    linked_transaction_count: int
    total_invested: float
    total_redeemed: float
    net_invested: float
    value: float
    gain_loss: float
    expected_maturity_gain: Optional[float] = None


class HoldingsTotals(BaseModel):
    net_invested: float
    value: float
    gain_loss: float
    expected_maturity_value: float


class HoldingsSummary(BaseModel):
    holdings: List[HoldingSummary]
    totals: HoldingsTotals


class LinkPreviewRequest(BaseModel):
    funding_account_id: uuid.UUID
    link_pattern: Optional[str] = None
    link_any_account: bool = False
    start_date: Optional[DateType] = None


class LinkedTransaction(BaseModel):
    id: uuid.UUID
    date: DateType
    type: str
    amount: float
    description: Optional[str] = None


class LinkPreviewResponse(BaseModel):
    count: int
    invested: float
    redeemed: float
    transactions: List[LinkedTransaction]


class InvestmentsSummaryResponse(BaseModel):
    group_a: GroupASummary
    group_b: GroupBSummary
    holdings: Optional[HoldingsSummary] = None
    # Combined headline figures: group_a totals + group_b running-principal totals.
    # Always lifetime figures, unaffected by the start_date/end_date view filter.
    lifetime_profit_loss: float
    currently_invested: float


class TimelineEvent(BaseModel):
    id: uuid.UUID
    date: DateType
    group: str  # 'A' | 'B' | 'H' (standalone holding)
    direction: str  # 'invested' | 'withdrawn'
    amount: float
    account_id: uuid.UUID
    account_name: str
    to_account_id: Optional[uuid.UUID] = None
    to_account_name: Optional[str] = None
    category_id: Optional[uuid.UUID] = None
    category_name: Optional[str] = None
    category_color: Optional[str] = None
    running_principal_after: Optional[float] = None
    realized_gain_loss_delta: Optional[float] = None
    description: Optional[str] = None


class InvestmentsTimelineResponse(BaseModel):
    events: List[TimelineEvent]
    total_count: int
