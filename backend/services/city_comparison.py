"""Compare spending between two periods of living in different cities.

Every expense/income transaction in a period is put into a bucket by its
category name. Income booked to a spending category (refunds, deposit
returns, reimbursements) reduces that bucket's spend. Buckets marked
``excluded`` are left out of all totals: savings, transfers, tax, and
family/Panipat/gift money, which is not a cost of living in a city.
"""
from __future__ import annotations

import re
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime
from typing import Dict, Iterable, List, Optional, Tuple

# (bucket, regex on category name, group). Order matters: first match wins.
# group: "core" = day-to-day living, "other" = lifestyle/one-off spend,
# "excluded" = left out of every total.
BUCKET_RULES: List[Tuple[str, str, str]] = [
    ("Investments & savings", r"^(Recurring Deposit|Mutual Fund|Fixed Deposit|Investment|Investments|Life Insurance|National Pension System|Interest)$", "excluded"),
    ("Salary", r"^Salary$", "excluded"),
    ("Transfers & card payments", r"^(Credit Card Payment|Transfer|Combined Payment|Family Combined Payment|Test|Cash Deposit|Cash Withdrawal|US Dollars|Refund)", "excluded"),
    ("Income tax", r"^Income Tax$", "excluded"),
    ("Family & Panipat", r"^(Family|Father|Panipat|Transfer to Dad|Transfer to Mother)", "excluded"),
    ("Gifts", r"(Gift|Crackers|Festivals|Rakhi|Birthday|Voucher)", "excluded"),
    ("Wedding & jewellery", r"(Wedd|Mangalsutra|Jewellery|Honeymoon|Black Tuxedo|Choreography)", "other"),
    ("Rent & housing", r"^(Rent|Brokerage|Furniture Rent|Rent Agreement|Leaving Charges|Bed Delivery)", "core"),
    ("Utilities & bills", r"(Broadband|Electricity|Phone Bill|LPG|Cooking Gas|Utilities|PNG)", "core"),
    ("Groceries & household", r"^(Groceries|Homeneeds|Fruits|Condiments|House Help|Cooking Help|Plumber|Carpenter|Home |Dry Cleaning|Ant Rep|Disposable|Light Bulb|Bell|Tailor|Stationery|Print)", "core"),
    ("Eating out & food delivery", r"^(Dining Out|Food|Food Order|Beverages|Sweets|Popcorn)$", "core"),
    ("Car loan EMI", r"^Kia Seltos$", "other"),
    ("Vehicle purchase & one-offs", r"^Pulsar NS200$", "other"),
    ("Commute & vehicle running", r"(Petrol|Fuel|Fastag|Car Wash|Parking|Bike|Pulsar|Kia Seltos Service|Pollution|Road Toll|Transport$|Helmet|Car Transport)", "core"),
    ("Health & fitness", r"(Medicine|Health|Blood Test|Lab Test|OPD|Fitness|Protein|Omega|IUI|Cloudnine|Grooming|Eye)", "core"),
    ("Insurance", r"^Insurance$", "other"),
    ("Clothes & shopping", r"(Clothes|Shopping|Shoes|Footwear|Accessories|Wife|Watch|Backpack|Moisturiser|Shampoo|Trimmer)", "core"),
    ("Travel & vacations", r"(Travel|Vacation|Klook|Forex|SGD|Accomodation|Visa|Passport|Ropeway|Souvenier|Amusement|Platform Ticket|Logistics)", "other"),
    ("Entertainment & subscriptions", r"(Netflix|Prime|Hotstar|Youtube|Google One|Claude|IntelliJ|Splitwise|Subscriptions|Entertainment|Comic Con|Comedy|Gaming|Games|Bowling|Music|Light Novel|Recreation|Sports|Credit Information)", "core"),
    ("Gadgets, furniture & appliances", r".", "other"),
]
_COMPILED = [(name, re.compile(rx), group) for name, rx, group in BUCKET_RULES]
UNCATEGORIZED = "(Uncategorized)"


def bucket_for(category_name: Optional[str]) -> Tuple[str, str]:
    name = category_name or UNCATEGORIZED
    for bucket, rx, group in _COMPILED:
        if rx.search(name):
            return bucket, group
    return "Gadgets, furniture & appliances", "other"


@dataclass
class Period:
    key: str
    city: str
    start: date
    end: date  # inclusive

    @property
    def months(self) -> float:
        return round(((self.end - self.start).days + 1) / (365.25 / 12), 2)

    def contains(self, d: date) -> bool:
        return self.start <= d <= self.end


@dataclass
class Txn:
    date: date
    type: str  # expense | income
    amount: float
    category: Optional[str]


def _as_date(d) -> date:
    return d.date() if isinstance(d, datetime) else d


def build_comparison(
    txns: Iterable[Txn],
    periods: List[Period],
    rent_paid_by_others: Optional[Dict[str, float]] = None,
    car_emi: float = 0.0,
) -> dict:
    """rent_paid_by_others: period key -> rent paid outside this account
    (e.g. by a spouse), added to "Rent & housing" for that period.

    car_emi: when set, the car loan is a fixed cost that does not depend on
    the city, so "Car loan EMI" is counted at this amount every month in
    every period. Payments of exactly this amount are the EMI; anything else
    booked to the car (booking fees, prepayments) goes to
    "Vehicle purchase & one-offs" at its actual amount."""
    bucket_totals: Dict[str, Dict[str, float]] = defaultdict(lambda: defaultdict(float))
    category_totals: Dict[Tuple[str, str], Dict[str, float]] = defaultdict(lambda: defaultdict(float))
    salary: Dict[str, float] = defaultdict(float)
    rent_by_month: Dict[str, float] = defaultdict(float)
    monthly: Dict[str, Dict[str, float]] = defaultdict(lambda: {"core": 0.0, "total": 0.0})

    for t in txns:
        if t.type not in ("expense", "income"):
            continue
        d = _as_date(t.date)
        period = next((p for p in periods if p.contains(d)), None)
        if period is None:
            continue
        bucket, group = bucket_for(t.category)
        if bucket == "Car loan EMI" and car_emi and not (t.type == "expense" and abs(t.amount - car_emi) < 1):
            bucket = "Vehicle purchase & one-offs"
        if bucket == "Salary":
            if t.type == "income":
                salary[period.key] += t.amount
            continue
        signed = t.amount if t.type == "expense" else -t.amount
        bucket_totals[bucket][period.key] += signed
        category_totals[(bucket, t.category or UNCATEGORIZED)][period.key] += signed
        if group == "excluded":
            continue
        month = d.strftime("%Y-%m")
        monthly[month]["total"] += signed
        if group == "core":
            monthly[month]["core"] += signed
        if bucket == "Rent & housing" and t.category == "Rent" and t.type == "expense":
            rent_by_month[month] += t.amount

    for key, amount in (rent_paid_by_others or {}).items():
        if amount:
            bucket_totals["Rent & housing"][key] += amount
            category_totals[("Rent & housing", "Rent paid by others")][key] += amount

    if car_emi:
        for p in periods:
            fixed = car_emi * p.months
            bucket_totals["Car loan EMI"][p.key] = fixed
            category_totals.pop(("Car loan EMI", "Kia Seltos"), None)
            category_totals[("Car loan EMI", f"Kia Seltos, ₹{car_emi:,.0f} every month")][p.key] = fixed

    group_of = {name: group for name, _, group in BUCKET_RULES}
    order = [name for name, _, _ in BUCKET_RULES if name != "Salary"]

    def per_month(total: float, p: Period) -> float:
        return round(total / p.months, 2) if p.months else 0.0

    buckets = []
    for name in order:
        if name not in bucket_totals and group_of[name] != "core":
            continue
        cats = sorted(
            (
                {
                    "name": cat,
                    "totals": {p.key: round(v.get(p.key, 0.0), 2) for p in periods},
                }
                for (b, cat), v in category_totals.items() if b == name
            ),
            key=lambda c: -sum(abs(x) for x in c["totals"].values()),
        )
        buckets.append({
            "name": name,
            "group": group_of[name],
            "totals": {p.key: round(bucket_totals[name].get(p.key, 0.0), 2) for p in periods},
            "monthly": {p.key: per_month(bucket_totals[name].get(p.key, 0.0), p) for p in periods},
            "categories": cats,
        })

    def summarise(groups: Tuple[str, ...]) -> dict:
        out = {}
        for p in periods:
            total = sum(b["totals"][p.key] for b in buckets if b["group"] in groups)
            out[p.key] = {"total": round(total, 2), "monthly": per_month(total, p)}
        return out

    period_of_month = {}
    for m in monthly:
        y, mo = map(int, m.split("-"))
        period_of_month[m] = next((p.key for p in periods if p.contains(date(y, mo, 15)) or p.contains(date(y, mo, 1))), None)

    return {
        "periods": [
            {"key": p.key, "city": p.city, "start": p.start.isoformat(), "end": p.end.isoformat(), "months": p.months,
             "rent_paid_by_others": round((rent_paid_by_others or {}).get(p.key, 0.0), 2)}
            for p in periods
        ],
        "buckets": buckets,
        "core": summarise(("core",)),
        "all_spend": summarise(("core", "other")),
        "car_emi": round(car_emi, 2),
        "salary": {p.key: {"total": round(salary[p.key], 2), "monthly": per_month(salary[p.key], p)} for p in periods},
        "monthly": [
            {"month": m, "period": period_of_month[m], "core": round(v["core"], 2), "total": round(v["total"], 2),
             "rent": round(rent_by_month.get(m, 0.0), 2)}
            for m, v in sorted(monthly.items())
        ],
    }
