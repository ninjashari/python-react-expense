from datetime import date
from decimal import Decimal

from services.investment_service import ReplayTxn, replay_category_transactions


def _t(i, d, direction, amount, completed=False):
    return ReplayTxn(id=i, date=d, direction=direction, amount=Decimal(amount),
                     account_id='a', account_name='A', completed=completed)


def test_completed_withdrawal_books_leftover_principal_as_loss():
    res = replay_category_transactions([
        _t('1', date(2021, 1, 1), 'invested', '1000'),
        _t('2', date(2021, 2, 1), 'withdrawn', '400', completed=True),
    ])
    assert res.running_principal == Decimal('0')
    assert res.realized_gain_loss == Decimal('-600')
    assert res.events[-1].realized_gain_loss_delta == Decimal('-600')


def test_without_flag_no_loss_is_inferred():
    res = replay_category_transactions([
        _t('1', date(2021, 1, 1), 'invested', '1000'),
        _t('2', date(2021, 2, 1), 'withdrawn', '400'),
    ])
    assert res.running_principal == Decimal('600')
    assert res.realized_gain_loss == Decimal('0')


def test_completed_with_profit_has_no_loss():
    res = replay_category_transactions([
        _t('1', date(2021, 1, 1), 'invested', '1000'),
        _t('2', date(2021, 2, 1), 'withdrawn', '1300', completed=True),
    ])
    assert res.realized_gain_loss == Decimal('300')
    assert res.running_principal == Decimal('0')
