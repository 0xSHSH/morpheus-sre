"""Single-worker application. Run from the repository root."""

import asyncio
import os
import time
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlparse

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import providers
from .engine import SCENARIOS, Store, incident, resolve, simulation, step

ROOT = Path(__file__).resolve().parents[1]
load_dotenv(ROOT / ".env")
env = os.getenv


class Controller:
    def __init__(self):
        self.store = Store(env("DB_PATH", str(ROOT / "morpheus.db")))
        self.jobs = {}
        self.poller = None
        self.error = ""
        self.checked = None
        self.source = ""
        self.version = 0
        self.lock = asyncio.Lock()
        self.live = bool(
            env("DYNATRACE_API_URL", "").startswith("https://")
            and env("DYNATRACE_API_TOKEN")
        )
        rows = self.store.all()
        for row in rows:
            if row["source"] == "Demo" and row["status"] in (
                "Investigating",
                "Monitoring",
            ):
                row["status"] = "Interrupted"
                step(
                    row,
                    "Demo interrupted",
                    "The server restarted. Run a new simulation.",
                )
                self.save(row)
        if not rows and not self.live and env("SEED_DEMO", "true") == "true":
            for key, age in [("cache", 7600), ("pool", 3100), ("heap", 860)]:
                self.save(list(simulation(key, [], time.time() - age))[-1])

    def save(self, row):
        self.store.save(row)
        self.version += 1

    def find(self, iid):
        for row in self.store.all():
            if row["id"] == iid:
                return row
        raise HTTPException(404, "Incident not found")

    def status(self):
        return dict(
            running=bool(self.poller and not self.poller.done()),
            live=self.live,
            checked=self.checked,
            error=self.error,
            source=self.source,
            database="MongoDB" if self.store.mongo else "SQLite",
            gemini=bool(env("GOOGLE_API_KEY")),
            mcp=bool(env("MCP_COMMAND")),
            notifications=env("ENABLE_NOTIFICATIONS") == "true",
            scenarios={k: v[:2] for k, v in SCENARIOS.items()},
        )

    async def play(self, iid, events):
        try:
            for row in events:
                await asyncio.sleep(2)
                current = self.find(iid)
                if current["status"] == "Resolved":
                    break
                row["notes"] = current["notes"]
                self.save(row)
        finally:
            self.jobs.pop(iid, None)

    async def sync(self):
        async with self.lock, httpx.AsyncClient(
            base_url=env("DYNATRACE_API_URL"),
            timeout=12,
            headers={"Authorization": "Api-Token " + env("DYNATRACE_API_TOKEN")},
        ) as client:
            problems, self.source = await providers.read_problems(client)
            history = self.store.all()
            known = {r["problem_id"]: r for r in history if r.get("problem_id")}
            for row in known.values():
                if row["status"] != "Resolved":
                    detail = await providers.details(client, row["problem_id"])
                    if detail.get("status") == "CLOSED":
                        row = self.find(row["id"])
                        resolve(row, "Dynatrace confirmed CLOSED.")
                        self.save(row)
            for p in problems[:50]:
                pid = p["problemId"]
                if pid in known or p.get("status", "OPEN") != "OPEN":
                    continue
                data = await providers.details(client, pid)
                if data.get("status") != "OPEN":
                    continue
                service = (data.get("affectedEntities") or [{}])[0].get(
                    "name"
                ) or "Unknown"
                row = incident(
                    service,
                    data["title"],
                    "Critical"
                    if data.get("severityLevel") in ("AVAILABILITY", "ERROR")
                    else "High",
                    self.source,
                )
                row.update(problem_id=pid, status="Monitoring")
                step(row, "Problem detected", pid)
                await providers.enrich(
                    row,
                    data,
                    [
                        r
                        for r in history
                        if r["source"] != "Demo"
                        and r["service"] == service
                        and r["status"] == "Resolved"
                    ],
                )
                self.save(row)
                known[pid] = row
                await providers.notify(row)
                row["notes"] = self.find(row["id"])["notes"]
                self.save(row)
            self.checked = time.time()
            self.error = ""

    async def poll(self):
        while True:
            try:
                await self.sync()
            except Exception as exc:
                self.error = f"Sync failed ({type(exc).__name__}). Check the provider and access scopes."
            self.version += 1
            await asyncio.sleep(max(15, int(env("POLL_SECONDS") or 60)))


@asynccontextmanager
async def lifespan(app):
    global controller
    controller = Controller()
    yield
    tasks = list(controller.jobs.values()) + (
        [controller.poller] if controller.poller else []
    )
    for task in tasks:
        task.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)
    controller.store.close()


app = FastAPI(title="Morpheus SRE", lifespan=lifespan)
app.mount("/assets", StaticFiles(directory=ROOT / "frontend/dist"), name="assets")


@app.middleware("http")
async def local_only(request: Request, call_next):
    origin = request.headers.get("origin")
    if (
        request.method not in ("GET", "HEAD")
        and origin
        and urlparse(origin).netloc != request.headers.get("host")
    ):
        return JSONResponse({"detail": "Cross-origin action refused"}, status_code=403)
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.get("/api/v1/health")
async def health():
    return {"status": "ok"}


@app.get("/api/v1/diagnostics")
@app.get("/api/v1/agent/status")
async def status():
    return controller.status()


@app.post("/api/v1/agent/start")
async def start():
    if not controller.live:
        raise HTTPException(409, "Configure Dynatrace before polling")
    if not controller.status()["running"]:
        controller.poller = asyncio.create_task(controller.poll())
    return controller.status()


@app.post("/api/v1/agent/stop")
async def stop():
    if controller.poller:
        controller.poller.cancel()
        await asyncio.gather(controller.poller, return_exceptions=True)
        controller.poller = None
    return controller.status()


@app.get("/api/v1/incidents")
async def incidents(status: str | None = None):
    return [r for r in controller.store.all() if not status or r["status"] == status]


@app.get("/api/v1/incidents/{iid}")
async def get_incident(iid: str):
    return controller.find(iid)


@app.post("/api/v1/incidents/simulate", status_code=202)
async def simulate(scenario: str = "heap"):
    if scenario not in SCENARIOS:
        raise HTTPException(422, "Unknown scenario")
    if len(controller.jobs) >= 5:
        raise HTTPException(429, "Wait for a simulation to finish")
    events = simulation(scenario, controller.store.all())
    row = next(events)
    controller.save(row)
    controller.jobs[row["id"]] = asyncio.create_task(controller.play(row["id"], events))
    return row


class Note(BaseModel):
    text: str = Field(min_length=1, max_length=1000)


@app.post("/api/v1/incidents/{iid}/notes")
async def note(iid: str, note: Note):
    row = controller.find(iid)
    if not note.text.strip():
        raise HTTPException(422, "Empty note")
    row["notes"].append({"at": time.time(), "text": note.text.strip()})
    controller.save(row)
    return row


@app.websocket("/ws")
async def updates(ws: WebSocket):
    await ws.accept()
    seen = -1
    try:
        while True:
            if seen != controller.version:
                seen = controller.version
                await ws.send_json({"event": "refresh", "version": seen})
            try:
                if (await asyncio.wait_for(ws.receive(), 0.4))[
                    "type"
                ] == "websocket.disconnect":
                    break
            except TimeoutError:
                pass
    except (WebSocketDisconnect, OSError, RuntimeError):
        return


@app.get("/")
@app.get("/settings")
@app.get("/incidents")
@app.get("/incidents/{iid}")
async def index():
    return FileResponse(ROOT / "frontend/index.html")
