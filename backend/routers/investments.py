from fastapi import APIRouter, Depends, Query, HTTPException
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session
from typing import Optional
from datetime import date, datetime
from decimal import Decimal
import uuid

from database import get_db
from models.accounts import Account
from models.categories import Category
from models.users import User
from models_mongo.accounts import AccountDocument
from models_mongo.categories import CategoryDocument
from schemas.investments import (
    InvestmentAccountSummary,
    GroupATotals,
    GroupASummary,
    InvestmentCategorySummary,
    GroupBAccountSummary,
    GroupBTotals,
    GroupBSummary,
    InvestmentsSummaryResponse,
    TimelineEvent,
    InvestmentsTimelineResponse,
    InvestmentDirection,
    HOLDING_TYPES,
    HoldingCreate,
    HoldingUpdate,
    HoldingSummary,
    HoldingsTotals,
    HoldingsSummary,
    LinkPreviewRequest,
    LinkPreviewResponse,
    LinkedTransaction,
)
from services.holdings_service import (
    resolve_holdings,
    linked_transaction_ids,
    tracked_account_ids,
    holding_timeline_events,
    find_linked_transactions,
)
from models_mongo.investment_holdings import InvestmentHoldingDocument
from services.investment_service import (
    BALANCE_TRACKED_TYPES,
    compute_group_a,
    compute_group_a_mongo,
    fetch_group_b_transactions,
    fetch_group_b_transactions_mongo,
    replay_all_group_b_categories,
    build_group_b_account_cashflow,
    group_a_transaction_events,
    group_a_transaction_events_mongo,
    build_timeline,
)
from utils.auth import get_current_active_user
from config import READ_SOURCE

router = APIRouter()


def _parse_ids(raw: Optional[str]) -> Optional[set]:
    if not raw:
        return None
    return {uuid.UUID(part.strip()) for part in raw.split(',') if part.strip()}


def _fetch_summary_inputs_pg(db: Session, user_id: uuid.UUID, account_id_filter):
    group_a_calc = compute_group_a(db, user_id, account_id_filter)
    all_group_a_account_ids = {
        a.id for a in db.query(Account.id)
        .filter(Account.user_id == user_id, Account.type.in_(BALANCE_TRACKED_TYPES))
        .all()
    }
    group_b_txns = fetch_group_b_transactions(db, user_id, all_group_a_account_ids)
    categories = (
        db.query(Category)
        .filter(Category.user_id == user_id, Category.is_investment.is_(True))
        .all()
    )
    categories_by_id = {c.id: c for c in categories}
    return group_a_calc, all_group_a_account_ids, group_b_txns, categories_by_id


async def _fetch_summary_inputs_mongo(user_id: str, account_id_filter):
    group_a_calc = await compute_group_a_mongo(user_id, account_id_filter)
    all_accounts = await AccountDocument.find(AccountDocument.user_id == user_id).to_list()
    all_group_a_account_ids = {a.id for a in all_accounts if a.type in BALANCE_TRACKED_TYPES}
    group_b_txns = await fetch_group_b_transactions_mongo(user_id, all_group_a_account_ids)
    categories = await CategoryDocument.find(
        CategoryDocument.user_id == user_id, CategoryDocument.is_investment == True  # noqa: E712
    ).to_list()
    categories_by_id = {c.id: c for c in categories}
    return group_a_calc, all_group_a_account_ids, group_b_txns, categories_by_id


def _process_investments_summary(
    group_a_calc, all_group_a_account_ids, group_b_txns, categories_by_id,
    category_id_filter, account_id_filter, direction, start_date, end_date, holding_results=(),
) -> InvestmentsSummaryResponse:
    # Transactions linked to a standalone holding are accounted for by that holding.
    excluded = linked_transaction_ids(list(holding_results))
    group_b_txns = [t for t in group_b_txns if str(t.id) not in excluded]
    group_b_replay = replay_all_group_b_categories(group_b_txns)

    # Accounts mirrored by a holding (e.g. PPF) are shown there instead of in Group A.
    tracked = tracked_account_ids(list(holding_results))
    if tracked:
        kept = [r for r in group_a_calc.accounts if str(r.account.id) not in tracked]
        group_a_calc = type(group_a_calc)(
            accounts=kept,
            total_balance=sum((Decimal(r.account.balance or 0) for r in kept), Decimal('0')),
            total_net_invested=sum((r.net_invested for r in kept), Decimal('0')),
            total_implied_gain_loss=sum((r.implied_gain_loss for r in kept), Decimal('0')),
        )

    group_a_accounts = [
        InvestmentAccountSummary(
            id=r.account.id,
            name=r.account.name,
            type=r.account.type,
            balance=float(r.account.balance or Decimal('0')),
            interest_rate=float(r.account.interest_rate) if r.account.interest_rate is not None else None,
            status=r.account.status,
            opening_date=r.account.opening_date,
            net_invested=float(r.net_invested),
            implied_gain_loss=float(r.implied_gain_loss),
        )
        for r in group_a_calc.accounts
    ]
    group_a = GroupASummary(
        accounts=group_a_accounts,
        totals=GroupATotals(
            total_balance=float(group_a_calc.total_balance),
            total_net_invested=float(group_a_calc.total_net_invested),
            total_implied_gain_loss=float(group_a_calc.total_implied_gain_loss),
        ),
    )

    include_invested = direction in (InvestmentDirection.invested, InvestmentDirection.both)
    include_withdrawn = direction in (InvestmentDirection.withdrawn, InvestmentDirection.both)

    group_b_categories = []
    total_period_invested = Decimal('0')
    total_period_withdrawn = Decimal('0')
    total_lifetime_invested = Decimal('0')
    total_lifetime_withdrawn = Decimal('0')
    total_running_principal = Decimal('0')
    total_realized_gain_loss = Decimal('0')

    for category_id, replay in group_b_replay.items():
        if category_id_filter is not None and category_id not in category_id_filter:
            continue
        category = categories_by_id.get(category_id)
        if category is None:
            continue

        period_invested = Decimal('0')
        period_withdrawn = Decimal('0')
        lifetime_invested = Decimal('0')
        lifetime_withdrawn = Decimal('0')
        transaction_count = 0
        for ev in replay.events:
            amount = ev.amount
            in_period = (start_date is None or ev.date >= start_date) and (end_date is None or ev.date <= end_date)
            if ev.direction == 'invested':
                lifetime_invested += amount
                if include_invested and in_period:
                    period_invested += amount
                    transaction_count += 1
            else:
                lifetime_withdrawn += amount
                if include_withdrawn and in_period:
                    period_withdrawn += amount
                    transaction_count += 1

        total_period_invested += period_invested
        total_period_withdrawn += period_withdrawn
        total_lifetime_invested += lifetime_invested
        total_lifetime_withdrawn += lifetime_withdrawn
        total_running_principal += replay.running_principal
        total_realized_gain_loss += replay.realized_gain_loss

        group_b_categories.append(InvestmentCategorySummary(
            id=category_id,
            name=category.name,
            color=category.color,
            period_invested=float(period_invested),
            period_withdrawn=float(period_withdrawn),
            lifetime_invested=float(lifetime_invested),
            lifetime_withdrawn=float(lifetime_withdrawn),
            transaction_count=transaction_count,
            running_principal=float(replay.running_principal),
            realized_gain_loss=float(replay.realized_gain_loss),
        ))

    group_b_categories.sort(key=lambda c: c.lifetime_invested, reverse=True)

    scoped_group_b_txns = (
        [t for t in group_b_txns if t.category_id in category_id_filter]
        if category_id_filter is not None else group_b_txns
    )
    account_cashflow = build_group_b_account_cashflow(
        scoped_group_b_txns, account_id_filter, start_date, end_date
    )
    group_b_accounts = [
        GroupBAccountSummary(
            account_id=r.account_id,
            account_name=r.account_name,
            account_type=r.account_type,
            period_invested=float(r.period_invested if include_invested else Decimal('0')),
            period_withdrawn=float(r.period_withdrawn if include_withdrawn else Decimal('0')),
            lifetime_invested=float(r.lifetime_invested),
            lifetime_withdrawn=float(r.lifetime_withdrawn),
            transaction_count=r.transaction_count,
        )
        for r in account_cashflow
    ]

    group_b = GroupBSummary(
        categories=group_b_categories,
        accounts=group_b_accounts,
        totals=GroupBTotals(
            period_invested=float(total_period_invested),
            period_withdrawn=float(total_period_withdrawn),
            period_net=float(total_period_invested - total_period_withdrawn),
            lifetime_invested=float(total_lifetime_invested),
            lifetime_withdrawn=float(total_lifetime_withdrawn),
            total_running_principal=float(total_running_principal),
            total_realized_gain_loss=float(total_realized_gain_loss),
        ),
    )

    holdings = _holdings_summary(holding_results)
    holdings_gain = sum((r.gain_loss for r in holding_results), Decimal('0'))
    holdings_invested = sum((r.net_invested for r in holding_results), Decimal('0'))

    lifetime_profit_loss = group_a_calc.total_implied_gain_loss + total_realized_gain_loss + holdings_gain
    currently_invested = group_a_calc.total_net_invested + total_running_principal + holdings_invested

    return InvestmentsSummaryResponse(
        group_a=group_a,
        group_b=group_b,
        holdings=holdings,
        lifetime_profit_loss=float(lifetime_profit_loss),
        currently_invested=float(currently_invested),
    )


async def _scoped_holdings(user_id: str, account_id_filter, category_id_filter):
    """Holdings are scoped by the Accounts filter (their funding account). They have no
    category, so a Categories filter hides them."""
    if category_id_filter is not None:
        return []
    acct = {str(a) for a in account_id_filter} if account_id_filter is not None else None
    return await resolve_holdings(user_id, acct)


def _holding_fields(doc: InvestmentHoldingDocument) -> dict:
    return dict(
        name=doc.name, holding_type=doc.holding_type, institution=doc.institution,
        funding_account_id=doc.funding_account_id, link_pattern=doc.link_pattern,
        link_any_account=doc.link_any_account,
        tracked_account_id=doc.tracked_account_id,
        start_date=doc.start_date.date() if doc.start_date else None,
        invested_amount=doc.invested_amount, current_value=doc.current_value,
        current_value_as_of=doc.current_value_as_of.date() if doc.current_value_as_of else None,
        maturity_amount=doc.maturity_amount,
        maturity_date=doc.maturity_date.date() if doc.maturity_date else None,
        installment_amount=doc.installment_amount, interest_rate=doc.interest_rate,
        status=doc.status, notes=doc.notes,
    )


def _holdings_summary(results) -> HoldingsSummary:
    items = [
        HoldingSummary(
            id=r.doc.id, **_holding_fields(r.doc),
            funding_account_name=r.funding_account_name,
            linked_transaction_count=len(r.linked),
            total_invested=float(r.invested), total_redeemed=float(r.redeemed),
            net_invested=float(r.net_invested), value=float(r.value), gain_loss=float(r.gain_loss),
            expected_maturity_gain=float(r.expected_maturity_gain) if r.expected_maturity_gain is not None else None,
        )
        for r in results
    ]
    active = [r for r in results if r.doc.status == "active"]
    return HoldingsSummary(
        holdings=items,
        totals=HoldingsTotals(
            net_invested=float(sum((r.net_invested for r in active), Decimal('0'))),
            value=float(sum((r.value for r in active), Decimal('0'))),
            gain_loss=float(sum((r.gain_loss for r in results), Decimal('0'))),
            expected_maturity_value=float(sum(
                (Decimal(str(r.doc.maturity_amount)) if r.doc.maturity_amount is not None else r.value for r in active),
                Decimal('0'),
            )),
        ),
    )


def _to_dt(d):
    return datetime.combine(d, datetime.min.time()) if d else None


def _validate_holding(payload) -> dict:
    if payload.holding_type not in HOLDING_TYPES:
        raise HTTPException(status_code=400, detail=f"holding_type must be one of {', '.join(HOLDING_TYPES)}")
    if payload.status not in ("active", "closed"):
        raise HTTPException(status_code=400, detail="status must be 'active' or 'closed'")
    if not payload.name.strip():
        raise HTTPException(status_code=400, detail="name is required")
    data = payload.dict()
    data["name"] = data["name"].strip()
    data["funding_account_id"] = str(payload.funding_account_id)
    data["link_pattern"] = (payload.link_pattern or "").strip() or None
    data["tracked_account_id"] = str(payload.tracked_account_id) if payload.tracked_account_id else None
    for k in ("start_date", "current_value_as_of", "maturity_date"):
        data[k] = _to_dt(data[k])
    return data


async def _get_owned_holding(holding_id: str, user_id: str) -> InvestmentHoldingDocument:
    doc = await InvestmentHoldingDocument.get(holding_id)
    if not doc or doc.user_id != user_id:
        raise HTTPException(status_code=404, detail="Holding not found")
    return doc


async def _get_owned_account(account_id: str, user_id: str):
    acc = await AccountDocument.get(account_id)
    if not acc or acc.user_id != user_id:
        raise HTTPException(status_code=404, detail="Funding account not found")
    return acc


@router.get("/holdings", response_model=HoldingsSummary)
async def list_holdings(current_user=Depends(get_current_active_user)):
    return _holdings_summary(await resolve_holdings(str(current_user.id)))


@router.post("/holdings", response_model=HoldingSummary, status_code=201)
async def create_holding(payload: HoldingCreate, current_user=Depends(get_current_active_user)):
    user_id = str(current_user.id)
    data = _validate_holding(payload)
    await _get_owned_account(data["funding_account_id"], user_id)
    if data["tracked_account_id"]:
        await _get_owned_account(data["tracked_account_id"], user_id)
    now = datetime.utcnow()
    doc = InvestmentHoldingDocument(id=str(uuid.uuid4()), user_id=user_id, created_at=now, updated_at=now, **data)
    await doc.insert()
    return next(h for h in _holdings_summary(await resolve_holdings(user_id)).holdings if str(h.id) == doc.id)


@router.put("/holdings/{holding_id}", response_model=HoldingSummary)
async def update_holding(holding_id: uuid.UUID, payload: HoldingUpdate, current_user=Depends(get_current_active_user)):
    user_id = str(current_user.id)
    doc = await _get_owned_holding(str(holding_id), user_id)
    data = _validate_holding(payload)
    await _get_owned_account(data["funding_account_id"], user_id)
    if data["tracked_account_id"]:
        await _get_owned_account(data["tracked_account_id"], user_id)
    await doc.set({**data, "updated_at": datetime.utcnow()})
    return next(h for h in _holdings_summary(await resolve_holdings(user_id)).holdings if str(h.id) == doc.id)


@router.delete("/holdings/{holding_id}", status_code=204)
async def delete_holding(holding_id: uuid.UUID, current_user=Depends(get_current_active_user)):
    doc = await _get_owned_holding(str(holding_id), str(current_user.id))
    await doc.delete()


@router.post("/holdings/preview-links", response_model=LinkPreviewResponse)
async def preview_holding_links(payload: LinkPreviewRequest, current_user=Depends(get_current_active_user)):
    """Which transactions a funding account + link pattern + start date would link to a holding."""
    user_id = str(current_user.id)
    await _get_owned_account(str(payload.funding_account_id), user_id)
    txns = await find_linked_transactions(
        user_id, str(payload.funding_account_id), payload.link_pattern, payload.start_date, payload.link_any_account
    )
    return LinkPreviewResponse(
        count=len(txns),
        invested=float(sum(Decimal(str(t.amount)) for t in txns if t.type == "expense")),
        redeemed=float(sum(Decimal(str(t.amount)) for t in txns if t.type == "income")),
        transactions=[
            LinkedTransaction(id=t.id, date=t.date.date(), type=t.type, amount=t.amount, description=t.description)
            for t in reversed(txns)
        ],
    )


@router.get("/summary", response_model=InvestmentsSummaryResponse)
async def get_investments_summary(
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    account_ids: Optional[str] = Query(None, description="Comma-separated account IDs"),
    category_ids: Optional[str] = Query(None, description="Comma-separated category IDs"),
    direction: InvestmentDirection = InvestmentDirection.both,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_active_user)
):
    """
    Investments summary split into two non-overlapping groups:
    - Group A: accounts of type 'investment'/'ppf' — balance-tracked, with a
      lifetime net-invested figure (including transfers) and an implied gain/loss.
    - Group B: transactions tagged with an investment category on any OTHER
      account — cash-flow only, plus a running-principal "realized gain/loss"
      heuristic (see services/investment_service.replay_category_transactions).

    account_ids/category_ids are SCOPE filters: they change which Group A accounts
    and Group B categories are included at all (and therefore feed the lifetime
    totals). start_date/end_date/direction are VIEW filters: they only trim the
    displayed period/period-direction cash-flow figures — they never affect the
    lifetime running-principal/realized-gain-loss numbers, which always reflect a
    category's full history.
    """
    account_id_filter = _parse_ids(account_ids)
    category_id_filter = _parse_ids(category_ids)

    if READ_SOURCE == "mongo":
        user_id_str = str(current_user.id)
        account_id_filter_mongo = {str(a) for a in account_id_filter} if account_id_filter is not None else None
        category_id_filter_mongo = {str(c) for c in category_id_filter} if category_id_filter is not None else None
        group_a_calc, all_group_a_account_ids, group_b_txns, categories_by_id = await _fetch_summary_inputs_mongo(
            user_id_str, account_id_filter_mongo
        )
        holding_results = await _scoped_holdings(user_id_str, account_id_filter, category_id_filter)
        return _process_investments_summary(
            group_a_calc, all_group_a_account_ids, group_b_txns, categories_by_id,
            category_id_filter_mongo, account_id_filter_mongo, direction, start_date, end_date, holding_results,
        )

    group_a_calc, all_group_a_account_ids, group_b_txns, categories_by_id = await run_in_threadpool(
        _fetch_summary_inputs_pg, db, current_user.id, account_id_filter
    )
    holding_results = await _scoped_holdings(str(current_user.id), account_id_filter, category_id_filter)
    return _process_investments_summary(
        group_a_calc, all_group_a_account_ids, group_b_txns, categories_by_id,
        category_id_filter, account_id_filter, direction, start_date, end_date, holding_results,
    )


def _fetch_timeline_inputs_pg(db: Session, user_id: uuid.UUID):
    all_group_a_account_ids = {
        a.id for a in db.query(Account.id)
        .filter(Account.user_id == user_id, Account.type.in_(BALANCE_TRACKED_TYPES))
        .all()
    }
    group_a_txns = group_a_transaction_events(db, user_id, list(all_group_a_account_ids))
    group_b_txns = fetch_group_b_transactions(db, user_id, all_group_a_account_ids)
    categories = (
        db.query(Category)
        .filter(Category.user_id == user_id, Category.is_investment.is_(True))
        .all()
    )
    categories_by_id = {c.id: c for c in categories}
    return all_group_a_account_ids, group_a_txns, group_b_txns, categories_by_id


async def _fetch_timeline_inputs_mongo(user_id: str):
    all_accounts = await AccountDocument.find(AccountDocument.user_id == user_id).to_list()
    all_group_a_account_ids = {a.id for a in all_accounts if a.type in BALANCE_TRACKED_TYPES}
    group_a_txns = await group_a_transaction_events_mongo(user_id, list(all_group_a_account_ids))
    group_b_txns = await fetch_group_b_transactions_mongo(user_id, all_group_a_account_ids)
    categories = await CategoryDocument.find(
        CategoryDocument.user_id == user_id, CategoryDocument.is_investment == True  # noqa: E712
    ).to_list()
    categories_by_id = {c.id: c for c in categories}
    return all_group_a_account_ids, group_a_txns, group_b_txns, categories_by_id


def _process_investments_timeline(
    all_group_a_account_ids, group_a_txns, group_b_txns, categories_by_id,
    account_id_filter, category_id_filter, direction, start_date, end_date, holding_results=(),
) -> InvestmentsTimelineResponse:
    excluded = linked_transaction_ids(list(holding_results))
    group_b_txns = [t for t in group_b_txns if str(t.id) not in excluded]
    group_b_replay = replay_all_group_b_categories(group_b_txns)
    tracked = tracked_account_ids(list(holding_results))
    if tracked:
        group_a_txns = [t for t in group_a_txns if str(t.account_id) not in tracked and str(t.to_account_id) not in tracked]
        all_group_a_account_ids = {a for a in all_group_a_account_ids if str(a) not in tracked}
    direction_value = None if direction == InvestmentDirection.both else direction.value

    events = build_timeline(
        group_a_txns,
        all_group_a_account_ids,
        group_b_replay,
        categories_by_id,
        account_ids_filter=account_id_filter,
        category_ids_filter=category_id_filter,
        direction_filter=direction_value,
        start_date=start_date,
        end_date=end_date,
    )

    response_events = [
        TimelineEvent(
            id=e.id,
            date=e.date,
            group=e.group,
            direction=e.direction,
            amount=float(e.amount),
            account_id=e.account_id,
            account_name=e.account_name,
            to_account_id=e.to_account_id,
            to_account_name=e.to_account_name,
            category_id=e.category_id,
            category_name=e.category_name,
            category_color=e.category_color,
            running_principal_after=float(e.running_principal_after) if e.running_principal_after is not None else None,
            realized_gain_loss_delta=float(e.realized_gain_loss_delta) if e.realized_gain_loss_delta is not None else None,
            description=e.description,
        )
        for e in events
    ]

    for h in holding_timeline_events(list(holding_results)):
        if direction_value and h['direction'] != direction_value:
            continue
        if (start_date and h['date'] < start_date) or (end_date and h['date'] > end_date):
            continue
        response_events.append(TimelineEvent(
            id=h['id'], date=h['date'], group='H', direction=h['direction'], amount=float(h['amount']),
            account_id=h['account_id'], account_name=h['account_name'],
            category_id=h['holding_id'], category_name=h['holding_name'], category_color=h['color'],
            running_principal_after=float(h['running_after']), description=h['description'],
        ))
    response_events.sort(key=lambda e: (e.date, str(e.id)))

    return InvestmentsTimelineResponse(events=response_events, total_count=len(response_events))


@router.get("/timeline", response_model=InvestmentsTimelineResponse)
async def get_investments_timeline(
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    account_ids: Optional[str] = Query(None, description="Comma-separated account IDs"),
    category_ids: Optional[str] = Query(None, description="Comma-separated category IDs"),
    direction: InvestmentDirection = InvestmentDirection.both,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_active_user),
):
    """
    Chronological invest/withdraw events across both groups, for the activity feed and the
    cumulative timeline chart. Filters here are VIEW filters applied to the merged, already-
    replayed event list — a category's running_principal_after/realized_gain_loss_delta always
    reflect its full lifetime history even if some events end up hidden by these filters.
    """
    account_id_filter = _parse_ids(account_ids)
    category_id_filter = _parse_ids(category_ids)

    if READ_SOURCE == "mongo":
        user_id_str = str(current_user.id)
        account_id_filter_mongo = {str(a) for a in account_id_filter} if account_id_filter is not None else None
        category_id_filter_mongo = {str(c) for c in category_id_filter} if category_id_filter is not None else None
        all_group_a_account_ids, group_a_txns, group_b_txns, categories_by_id = await _fetch_timeline_inputs_mongo(user_id_str)
        holding_results = await _scoped_holdings(user_id_str, account_id_filter, category_id_filter)
        return _process_investments_timeline(
            all_group_a_account_ids, group_a_txns, group_b_txns, categories_by_id,
            account_id_filter_mongo, category_id_filter_mongo, direction, start_date, end_date, holding_results,
        )

    all_group_a_account_ids, group_a_txns, group_b_txns, categories_by_id = await run_in_threadpool(
        _fetch_timeline_inputs_pg, db, current_user.id
    )
    holding_results = await _scoped_holdings(str(current_user.id), account_id_filter, category_id_filter)
    return _process_investments_timeline(
        all_group_a_account_ids, group_a_txns, group_b_txns, categories_by_id,
        account_id_filter, category_id_filter, direction, start_date, end_date, holding_results,
    )
