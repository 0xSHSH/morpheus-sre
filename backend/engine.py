"""Incident storage and repeatable telemetry exercises."""

import json
import os
import sqlite3
import time
import uuid

SCENARIOS = {
    "heap": (
        "payments-api",
        "Payment latency spike",
        "Critical",
        2480,
        12.4,
        "Heap grew from 43% to 96% after release 4.8.2. GC pauses exceeded 900 ms.",
        "Unbounded cache in release 4.8.2",
        "Compare heap profiles and canary a rollback to 4.8.1.",
    ),
    "pool": (
        "orders-db",
        "Connection pool exhausted",
        "High",
        1580,
        7.9,
        "All 80 database connections were busy. Query volume stayed flat after release 2.1.0.",
        "Connections held open by a new batch job",
        "Pause the batch job and check for idle transactions.",
    ),
    "cache": (
        "catalog-api",
        "Cache misses above baseline",
        "Medium",
        862,
        3.6,
        "The hit rate fell to 17% during a scheduled key rotation. No deployment was recorded.",
        "Cold cache after key rotation",
        "Warm the busiest keys in batches and watch origin latency.",
    ),
}


class Store:
    def __init__(self, path):
        self.mongo = None
        if os.getenv("MONGODB_URI"):
            from pymongo import MongoClient

            self.mongo = MongoClient(
                os.environ["MONGODB_URI"], serverSelectionTimeoutMS=4000
            )
            self.rows = self.mongo[os.getenv("MONGODB_DATABASE", "morpheus")].events_v2
            self.rows.create_index("detected_at")
        else:
            self.db = sqlite3.connect(path, check_same_thread=False)
            self.db.execute(
                "CREATE TABLE IF NOT EXISTS incidents(id TEXT PRIMARY KEY, data TEXT)"
            )

    def save(self, row):
        if self.mongo:
            self.rows.replace_one({"_id": row["id"]}, dict(row), upsert=True)
        else:
            with self.db:
                self.db.execute(
                    "INSERT OR REPLACE INTO incidents VALUES (?,?)",
                    (row["id"], json.dumps(row)),
                )

    def all(self):
        if self.mongo:
            return list(self.rows.find({}, {"_id": 0}).sort("detected_at", -1))
        return sorted(
            (
                json.loads(data)
                for (data,) in self.db.execute("SELECT data FROM incidents")
            ),
            key=lambda x: x["detected_at"],
            reverse=True,
        )

    def close(self):
        (self.mongo if self.mongo else self.db).close()


def incident(service, title, severity, source="Demo", start=None):
    return dict(
        id="INC-" + uuid.uuid4().hex[:8].upper(),
        service=service,
        title=title,
        severity=severity,
        source=source,
        detected_at=start or time.time(),
        resolved_at=None,
        status="Investigating",
        steps=[],
        series=[],
        root_cause="",
        recommendation="",
        error_rate=None,
        notes=[],
    )


def step(row, title, detail, when=None):
    row["steps"].append(dict(title=title, detail=detail, at=when or time.time()))


def resolve(row, detail, when=None):
    row.update(status="Resolved", resolved_at=when or time.time())
    step(row, "Incident resolved", detail, row["resolved_at"])


def simulation(key, history, start=None):
    service, title, severity, peak, rate, evidence, cause, fix = SCENARIOS[key]
    row = incident(service, title, severity, start=start)
    row.update(
        scenario=key,
        error_rate=rate,
        series=[
            int(peak * f)
            for f in (
                0.047,
                0.052,
                0.041,
                0.06,
                0.055,
                0.084,
                0.09,
                0.13,
                0.12,
                0.19,
                0.34,
                0.29,
                0.48,
                0.64,
                0.58,
                0.81,
                0.73,
                1,
            )
        ],
    )
    start = row["detected_at"]
    step(
        row,
        "Anomaly detected",
        f"{service} reached {peak:,} ms p95 with {rate}% errors.",
        start,
    )
    yield row
    step(row, "Evidence collected", evidence, start + 2)
    yield row
    previous = [
        r for r in history if r.get("scenario") == key and r["status"] == "Resolved"
    ]
    step(
        row,
        "History searched",
        f"Found {len(previous)} resolved incidents for the same scenario.",
        start + 4,
    )
    yield row
    row.update(root_cause=cause, recommendation=fix)
    step(row, "Likely cause identified", cause, start + 6)
    yield row
    row["status"] = "Monitoring"
    step(
        row,
        "Recovery check",
        "Simulating recovery. No external actions were taken.",
        start + 8,
    )
    yield row
    row.update(error_rate=0.2)
    row["series"].extend(
        [int(peak * f) for f in (0.76, 0.58, 0.25, 0.11, 0.08, 0.05, 0.04)]
    )
    resolve(row, "Three consecutive simulated samples below 250 ms.", start + 10)
    yield row
