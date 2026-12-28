from datetime import UTC, timedelta


def summarize(total, closed, active_users, now):
    """Return overall metrics and seven UTC calendar buckets from completed tasks."""
    today = now.astimezone(UTC).date()
    first = today - timedelta(days=6)
    counts = {first + timedelta(days=index): 0 for index in range(7)}
    close_hours = []
    for task in closed:
        completed_at = task["completedAt"]
        bucket = completed_at.date()
        if bucket in counts:
            counts[bucket] += 1
        elapsed = (completed_at - task["createdAt"]).total_seconds()
        if elapsed >= 0:
            close_hours.append(elapsed / 3600)

    return {
        "totalTasks": total,
        "completedTasks": len(closed),
        "completionRate": round(100 * len(closed) / total, 1) if total else 0,
        "averageCloseHours": round(sum(close_hours) / len(close_hours), 2) if close_hours else None,
        "velocity": sum(counts.values()),
        "activeUsers": active_users,
        "daily": [{"date": key.isoformat(), "completed": value} for key, value in counts.items()],
        "asOf": now.isoformat(),
    }
