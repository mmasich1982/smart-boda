# backend/app/services/retention.py
# SMART BIZNA ONE-YEAR RETENTION RULES, as plain date functions (no database, no clock of their own, so they are easy to test and the same everywhere).
#   * Nothing is kept for more than one year from today's date: the first day kept is the SAME CALENDAR DATE one year ago (29 Feb counts as 28 Feb).
#   * A Lipa Later record (a customer owing the business, or the business owing a supplier) that is still unpaid is removed when it is one year old, counted from its
#     sale / purchase date: it is removed ON that date (sale date + one year). The owner and the Administrator are warned LIPA_WARNING_DAYS before.
from datetime import date

LIPA_WARNING_DAYS = 30


def _shift_year(day: date, years: int) -> date:
    try:
        return day.replace(year=day.year + years)
    except ValueError:                                   # 29 February in a year that has none
        return day.replace(year=day.year + years, day=28)


def one_year_ago(today: date) -> date:
    return _shift_year(today, -1)


def retention_start(today: date) -> date:
    """The first day whose data is kept: the same calendar date one year ago. Summaries before it are deleted."""
    return one_year_ago(today)


def lipa_expiry(record_day: date) -> date:
    """The day an unpaid Lipa Later record is removed: its sale / purchase date plus one year."""
    return _shift_year(record_day, 1)


def lipa_days_left(record_day: date, today: date) -> int:
    return (lipa_expiry(record_day) - today).days


def lipa_expired(record_day: date, today: date) -> bool:
    return today >= lipa_expiry(record_day)


def lipa_in_warning(record_day: date, today: date) -> bool:
    """True from LIPA_WARNING_DAYS before the removal date until the day before it (not on the 31st day before, not on the day of removal)."""
    return 0 < lipa_days_left(record_day, today) <= LIPA_WARNING_DAYS
