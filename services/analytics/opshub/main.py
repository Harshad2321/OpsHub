import asyncio
import contextlib
import logging
import os
from datetime import UTC, datetime
from time import monotonic

import httpx
import psycopg
from fastapi import FastAPI, HTTPException, Request
from pymongo import MongoClient
from redis.asyncio import Redis
from redis.exceptions import RedisError

from .metrics import summarize

log = logging.getLogger(__name__)
CHANNEL = "opshub.activity.v1"


class Snapshot:
    def __init__(self, mongo, postgres_url):
        self.tasks = mongo[os.environ.get("MONGO_DB", "opshub")].tasks
        self.postgres_url = postgres_url
        self.cached = None
        self.generation = 0
        self.loaded_generation = -1
        self.loaded_at = 0
        self.lock = asyncio.Lock()

    def invalidate(self):
        self.generation += 1

    def compute(self):
        # One Mongo read makes the numerator and denominator consistent with each other.
        tasks = list(self.tasks.find(
            {"archived": False}, {"_id": 0, "createdAt": 1, "completedAt": 1}
        ).max_time_ms(5000))
        closed = [task for task in tasks if task.get("completedAt") is not None]
        with psycopg.connect(self.postgres_url, connect_timeout=5) as conn:
            conn.execute("SET statement_timeout = 5000")
            row = conn.execute("SELECT count(*) FROM users WHERE active").fetchone()
        return summarize(len(tasks), closed, row[0], datetime.now(UTC))

    async def get(self):
        async with self.lock:
            if (self.generation != self.loaded_generation or monotonic() - self.loaded_at >= 30):
                generation = self.generation
                self.cached = await asyncio.to_thread(self.compute)
                self.loaded_generation = generation
                self.loaded_at = monotonic()
            return self.cached


async def receive(redis, snapshot):
    while True:
        try:
            async with redis.pubsub() as subscription:
                await subscription.subscribe(CHANNEL)
                snapshot.invalidate()
                async for message in subscription.listen():
                    if message["type"] == "message":
                        snapshot.invalidate()
        except (RedisError, OSError) as error:
            log.warning("Redis subscription reconnecting (%s)", type(error).__name__)
            await asyncio.sleep(2)


@contextlib.asynccontextmanager
async def lifespan(app):
    mongo = MongoClient(os.environ["MONGO_URL"], tz_aware=True, serverSelectionTimeoutMS=5000)
    redis = Redis.from_url(os.environ["REDIS_URL"], socket_connect_timeout=5)
    app.state.snapshot = Snapshot(mongo, os.environ["POSTGRES_URL"])
    app.state.auth = httpx.AsyncClient(base_url=os.environ["AUTH_INTERNAL_ORIGIN"], timeout=5)
    listener = asyncio.create_task(receive(redis, app.state.snapshot))
    try:
        yield
    finally:
        listener.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await listener
        await app.state.auth.aclose()
        await redis.aclose()
        mongo.close()


app = FastAPI(title="OpsHub Analytics", lifespan=lifespan, docs_url=None, redoc_url=None)


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.get("/api/analytics/overview")
async def overview(request: Request):
    token = request.headers.get("Authorization", "")
    if not token.lower().startswith("bearer "):
        raise HTTPException(401, "Sign in to continue")
    try:
        response = await request.app.state.auth.get(
            "/api/auth/me", headers={"Authorization": token}
        )
        if response.status_code in (401, 403):
            raise HTTPException(401, "Session invalid or expired")
        response.raise_for_status()
        return await request.app.state.snapshot.get()
    except HTTPException:
        raise
    except Exception as error:
        log.warning("Analytics temporarily unavailable (%s)", type(error).__name__)
        raise HTTPException(503, "Analytics temporarily unavailable") from error
