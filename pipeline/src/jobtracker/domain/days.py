"""The Job Tracker's days are Eastern-time days: the daily run is at 7:30 AM Eastern, and a
job "added on Dec 25" means Dec 25 in New York, wherever the server's clock is set."""

from datetime import date, datetime
from zoneinfo import ZoneInfo

EASTERN = ZoneInfo("America/New_York")


def eastern_day(moment: datetime) -> date:
    if moment.tzinfo is None:
        raise ValueError("a moment without a time zone")
    return moment.astimezone(EASTERN).date()
