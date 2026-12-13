from datetime import date, datetime, time
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from config import READ_SOURCE
from database import get_db
from models.categories import Category
from models.transactions import Transaction
from models_mongo.categories import CategoryDocument
from models_mongo.transactions import TransactionDocument
from services.city_comparison import Period, Txn, build_comparison
from utils.auth import get_current_active_user

router = APIRouter()


def _fetch_pg(db: Session, user_id: uuid.UUID, start: date, end: date):
    rows = (
        db.query(Transaction.date, Transaction.type, Transaction.amount, Category.name)
        .outerjoin(Category, Category.id == Transaction.category_id)
        .filter(
            Transaction.user_id == user_id,
            Transaction.type.in_(("expense", "income")),
            Transaction.date >= datetime.combine(start, time.min),
            Transaction.date <= datetime.combine(end, time.max),
        )
        .all()
    )
    return [Txn(date=r[0], type=r[1], amount=float(r[2]), category=r[3]) for r in rows]


async def _fetch_mongo(user_id: str, start: date, end: date):
    categories = await CategoryDocument.find(CategoryDocument.user_id == user_id).to_list()
    names = {c.id: c.name for c in categories}
    docs = await TransactionDocument.find(
        TransactionDocument.user_id == user_id,
        TransactionDocument.date >= datetime.combine(start, time.min),
        TransactionDocument.date <= datetime.combine(end, time.max),
    ).to_list()
    return [
        Txn(date=d.date, type=d.type, amount=float(d.amount), category=names.get(d.category_id))
        for d in docs if d.type in ("expense", "income")
    ]


@router.get("/city-comparison")
async def city_comparison(
    city_a: str = Query("Bengaluru"),
    a_start: date = Query(date(2023, 6, 1)),
    a_end: date = Query(date(2025, 9, 30)),
    city_b: str = Query("Pune"),
    b_start: date = Query(date(2025, 10, 1)),
    b_end: date = Query(None),
    a_rent_by_others: float = Query(0, ge=0, description="Rent for period A paid outside this account"),
    b_rent_by_others: float = Query(0, ge=0, description="Rent for period B paid outside this account"),
    car_emi: float = Query(0, ge=0, description="Car loan EMI, counted every month in both periods (0 = use actual payments)"),
    db: Session = Depends(get_db),
    current_user=Depends(get_current_active_user),
):
    b_end = b_end or date.today()
    if a_start > a_end or b_start > b_end:
        raise HTTPException(status_code=400, detail="Each period's start must be on or before its end")
    periods = [Period("a", city_a, a_start, a_end), Period("b", city_b, b_start, b_end)]
    start, end = min(a_start, b_start), max(a_end, b_end)

    if READ_SOURCE == "mongo":
        txns = await _fetch_mongo(str(current_user.id), start, end)
    else:
        txns = await run_in_threadpool(_fetch_pg, db, uuid.UUID(str(current_user.id)), start, end)
    return build_comparison(txns, periods, {"a": a_rent_by_others, "b": b_rent_by_others}, car_emi)
