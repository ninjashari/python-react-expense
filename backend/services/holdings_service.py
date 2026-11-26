"""Standalone investment holdings (Mongo `investment_holdings`) and their linked transactions.

A holding's cash flow is the set of existing transactions on its funding account whose
description contains its link_pattern (case-insensitive; "|" separates alternatives), on/after its start_date:
  expense -> invested, income -> redeemed/matured.
These linked transactions are excluded from the Group B category replay so they aren't
counted twice in the headline figures.
"""
import re
from dataclasses import dataclass, field
from datetime import datetime, date as DateType
from decimal import Decimal
from typing import Dict, List, Optional, Set

from database_mongo import ensure_mongo_ready
from models_mongo import AccountDocument, TransactionDocument
from models_mongo.investment_holdings import InvestmentHoldingDocument

def _d(v) -> Decimal:
    return Decimal(str(v)) if v is not None else Decimal("0")


def _as_datetime(v) -> Optional[datetime]:
    if v is None or isinstance(v, datetime):
        return v
    return datetime.combine(v, datetime.min.time())


async def find_linked_transactions(
    user_id: str, funding_account_id: str, link_pattern: Optional[str], start_date=None, any_account: bool = False
) -> List[TransactionDocument]:
    # Several alternatives may be given separated by "|" (e.g. "folio 123|folio 456").
    parts = [p.strip() for p in (link_pattern or "").split("|") if p.strip()]
    if not parts:
        return []
    query = {
        "user_id": user_id,
        "type": {"$in": ["income", "expense"]},
        "description": {"$regex": "|".join(re.escape(p) for p in parts), "$options": "i"},
    }
    if not any_account:
        query["account_id"] = funding_account_id
    if start_date:
        query["date"] = {"$gte": _as_datetime(start_date)}
    return await TransactionDocument.find(query).sort("date").to_list()


@dataclass
class HoldingResult:
    doc: InvestmentHoldingDocument
    funding_account_name: str
    linked: List[TransactionDocument] = field(default_factory=list)
    invested: Decimal = Decimal("0")
    redeemed: Decimal = Decimal("0")
    net_invested: Decimal = Decimal("0")       # principal still deployed (0 once closed)
    value: Decimal = Decimal("0")              # current value (0 once closed)
    gain_loss: Decimal = Decimal("0")          # unrealized if active, realized if closed
    expected_maturity_gain: Optional[Decimal] = None


async def resolve_holdings(user_id: str, account_id_filter: Optional[Set[str]] = None) -> List[HoldingResult]:
    if not await ensure_mongo_ready():
        return []
    docs = await InvestmentHoldingDocument.find(InvestmentHoldingDocument.user_id == user_id).to_list()
    if account_id_filter is not None:
        docs = [d for d in docs if d.funding_account_id in account_id_filter]
    account_docs = {a.id: a for a in await AccountDocument.find(AccountDocument.user_id == user_id).to_list()}
    accounts = {k: a.name for k, a in account_docs.items()}

    results = []
    for doc in docs:
        tracked = account_docs.get(doc.tracked_account_id) if doc.tracked_account_id else None
        if tracked is not None:
            linked = await find_tracked_account_transfers(user_id, tracked.id, doc.start_date)
        else:
            linked = await find_linked_transactions(
                user_id, doc.funding_account_id, doc.link_pattern, doc.start_date, doc.link_any_account
            )
        r = HoldingResult(doc=doc, funding_account_name=accounts.get(doc.funding_account_id, "Unknown"), linked=linked)
        if tracked is not None:
            r.invested = sum((_d(t.amount) for t in linked if t.to_account_id == tracked.id), Decimal("0"))
            r.redeemed = sum((_d(t.amount) for t in linked if t.account_id == tracked.id), Decimal("0"))
        elif doc.link_pattern:
            r.invested = sum((_d(t.amount) for t in linked if t.type == "expense"), Decimal("0"))
            r.redeemed = sum((_d(t.amount) for t in linked if t.type == "income"), Decimal("0"))
        else:
            r.invested = _d(doc.invested_amount)

        if doc.status == "closed":
            r.gain_loss = r.redeemed - r.invested
        else:
            r.net_invested = r.invested - r.redeemed
            if tracked is not None:
                r.value = _d(tracked.balance)
            else:
                r.value = _d(doc.current_value) if doc.current_value is not None else r.net_invested
            r.gain_loss = r.value - r.net_invested
            if doc.maturity_amount is not None:
                r.expected_maturity_gain = _d(doc.maturity_amount) - r.net_invested
        results.append(r)

    results.sort(key=lambda r: (r.doc.status != "active", -r.value))
    return results


async def find_tracked_account_transfers(user_id: str, account_id: str, start_date=None) -> List[TransactionDocument]:
    """Transfers into (invested) and out of (redeemed) a tracked account. Interest credited
    inside the account is not principal - it shows up as the gap between balance and net invested."""
    query = {
        "user_id": user_id,
        "type": "transfer",
        "$or": [{"to_account_id": account_id}, {"account_id": account_id}],
    }
    if start_date:
        query["date"] = {"$gte": _as_datetime(start_date)}
    return await TransactionDocument.find(query).sort("date").to_list()


def tracked_account_ids(results: List[HoldingResult]) -> Set[str]:
    return {r.doc.tracked_account_id for r in results if r.doc.tracked_account_id}


def linked_transaction_ids(results: List[HoldingResult]) -> Set[str]:
    return {str(t.id) for r in results for t in r.linked}
