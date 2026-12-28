import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, Mock

import httpx

from opshub.main import Snapshot, app


def test_snapshot_caches_and_invalidates_after_updates():
    async def check():
        snapshot = Snapshot(MagicMock(), "")
        snapshot.compute = Mock(side_effect=[{"velocity": 1}, {"velocity": 2}])
        assert await snapshot.get() == {"velocity": 1}
        assert await snapshot.get() == {"velocity": 1}
        snapshot.invalidate()
        assert await snapshot.get() == {"velocity": 2}
        assert snapshot.compute.call_count == 2
    asyncio.run(check())


def test_analytics_requires_current_authorization(monkeypatch):
    async def check():
        auth = SimpleNamespace(get=AsyncMock(return_value=httpx.Response(401)))
        snapshot = SimpleNamespace(get=AsyncMock())
        monkeypatch.setattr(app.state, "auth", auth, raising=False)
        monkeypatch.setattr(app.state, "snapshot", snapshot, raising=False)
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            assert (await client.get("/api/analytics/overview")).status_code == 401
            denied = await client.get(
                "/api/analytics/overview", headers={"Authorization": "Bearer expired"}
            )
            assert denied.status_code == 401
            snapshot.get.assert_not_awaited()
    asyncio.run(check())


def test_analytics_returns_the_snapshot_for_an_active_account(monkeypatch):
    async def check():
        auth = SimpleNamespace(get=AsyncMock(return_value=httpx.Response(
            200, request=httpx.Request("GET", "http://auth/api/auth/me"),
        )))
        snapshot = SimpleNamespace(get=AsyncMock(return_value={"velocity": 3}))
        monkeypatch.setattr(app.state, "auth", auth, raising=False)
        monkeypatch.setattr(app.state, "snapshot", snapshot, raising=False)
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            response = await client.get(
                "/api/analytics/overview", headers={"Authorization": "Bearer valid"}
            )
            assert response.status_code == 200
            assert response.json() == {"velocity": 3}
            assert (await client.get("/health")).json() == {"status": "ok"}
    asyncio.run(check())
