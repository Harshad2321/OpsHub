from datetime import UTC, datetime, timedelta

from opshub.metrics import summarize

NOW = datetime(2026, 5, 8, 12, tzinfo=UTC)


def test_empty_snapshot_has_no_average_and_seven_days():
    result = summarize(0, [], 0, NOW)
    assert result["averageCloseHours"] is None
    assert result["completionRate"] == 0
    assert result["velocity"] == 0
    assert len(result["daily"]) == 7


def test_completion_percentage_and_average_close_hours():
    closed = [
        {"createdAt": NOW - timedelta(hours=2), "completedAt": NOW},
        {"createdAt": NOW - timedelta(hours=4), "completedAt": NOW},
    ]
    result = summarize(5, closed, 8, NOW)
    assert result["averageCloseHours"] == 3
    assert result["completionRate"] == 40
    assert result["activeUsers"] == 8
    assert result["completedTasks"] == 2


def test_velocity_is_bounded_by_the_last_seven_utc_calendar_days():
    closed = [
        {"createdAt": NOW - timedelta(days=8), "completedAt": NOW - timedelta(days=7)},
        {"createdAt": NOW - timedelta(days=7), "completedAt": NOW - timedelta(days=6)},
        {"createdAt": NOW, "completedAt": NOW},
        {"createdAt": NOW, "completedAt": NOW + timedelta(days=1)},
    ]
    result = summarize(4, closed, 1, NOW)
    assert result["velocity"] == 2
    assert result["daily"][0] == {"date": "2026-05-02", "completed": 1}
    assert result["daily"][-1] == {"date": "2026-05-08", "completed": 1}


def test_negative_intervals_are_excluded_from_average():
    result = summarize(1, [{"createdAt": NOW + timedelta(hours=1), "completedAt": NOW}], 1, NOW)
    assert result["averageCloseHours"] is None
    assert result["velocity"] == 1
