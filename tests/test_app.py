import asyncio
import os
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend import providers
from backend.engine import SCENARIOS, simulation
from backend.main import Controller, app


class ConsoleTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.enterContext(
            patch.dict(os.environ, {"DB_PATH": tmp.name + "/test.db"}, clear=True)
        )
        self.client = self.enterContext(TestClient(app))

    def test_seed(self):
        rows = self.client.get("/api/v1/incidents").json()
        self.assertEqual(len(rows), 3)
        self.assertTrue(all(r["source"] == "Demo" for r in rows))

    def test_bundle(self):
        for path in [
            "/",
            "/settings",
            "/incidents",
            "/assets/main.js",
            "/assets/main.css",
        ]:
            self.assertEqual(self.client.get(path).status_code, 200)

    def test_durable_note(self):
        iid = self.client.get("/api/v1/incidents").json()[0]["id"]
        url = f"/api/v1/incidents/{iid}/notes"
        self.assertEqual(self.client.post(url, json={"text": "  "}).status_code, 422)
        self.client.post(url, json={"text": "Ready for review"}).raise_for_status()
        other = Controller()
        self.assertEqual(other.find(iid)["notes"][0]["text"], "Ready for review")
        other.store.close()

    def test_websocket_simulation(self):
        with self.client.websocket_connect("/ws") as ws:
            before = ws.receive_json()["version"]
            res = self.client.post("/api/v1/incidents/simulate?scenario=pool")
            self.assertEqual(res.status_code, 202)
            self.assertEqual(res.json()["status"], "Investigating")
            self.assertGreater(ws.receive_json()["version"], before)

    def test_validation(self):
        self.assertEqual(
            self.client.post("/api/v1/incidents/simulate?scenario=missing").status_code,
            422,
        )
        self.assertEqual(self.client.get("/api/v1/incidents/unknown").status_code, 404)
        self.assertEqual(self.client.post("/api/v1/agent/start").status_code, 409)
        self.assertEqual(
            self.client.post(
                "/api/v1/incidents/simulate",
                headers={"origin": "https://elsewhere.example"},
            ).status_code,
            403,
        )

    def test_all_scenarios(self):
        for key in SCENARIOS:
            events = simulation(key, [])
            states = []
            for r in events:
                states.append(r["status"])
            self.assertEqual(states, ["Investigating"] * 4 + ["Monitoring", "Resolved"])
            self.assertEqual(len(r["steps"]), 6)
            self.assertLess(max(r["series"][-3:]), 250)
            self.assertTrue(r["root_cause"] and r["recommendation"])

    def test_demo_delivery_blocked(self):
        with (
            patch.dict(
                os.environ,
                {
                    "ENABLE_NOTIFICATIONS": "true",
                    "SLACK_WEBHOOK_URL": "https://example.org",
                },
            ),
            patch("httpx.AsyncClient.post") as send,
        ):
            asyncio.run(providers.notify({"source": "Demo"}))
            send.assert_not_called()


class SyncTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.enterContext(
            patch.dict(
                os.environ,
                {
                    "DB_PATH": ":memory:",
                    "DYNATRACE_API_URL": "https://example.org",
                    "DYNATRACE_API_TOKEN": "test",
                },
                clear=True,
            )
        )
        self.c = Controller()
        self.addCleanup(self.c.store.close)

    async def test_live_dedup_and_resolution(self):
        problem = {"problemId": "P-1", "status": "OPEN", "title": "Slow response"}
        with (
            patch.object(
                providers, "read_problems", return_value=([problem], "Dynatrace REST")
            ) as read,
            patch.object(providers, "details", return_value=problem) as details,
            patch.object(providers, "notify") as notify,
        ):
            await self.c.sync()
            await self.c.sync()
            notify.assert_awaited_once()
            read.return_value = ([], "Dynatrace REST")
            await self.c.sync()
            self.assertEqual(self.c.store.all()[0]["status"], "Monitoring")
            details.return_value = {"status": "CLOSED"}
            await self.c.sync()
            self.assertEqual(len(self.c.store.all()), 1)
            self.assertEqual(self.c.store.all()[0]["status"], "Resolved")

    async def test_tool_response(self):
        with (
            patch.dict(os.environ, {"MCP_COMMAND": "example"}),
            patch.object(providers, "tool", return_value={"problems": []}) as call,
        ):
            self.assertEqual(await providers.read_problems(None), ([], "Dynatrace MCP"))
            call.assert_awaited_once_with("list_problems", {"status": "OPEN"})

    async def test_no_fake_live_incidents(self):
        with patch.object(providers, "read_problems", side_effect=TimeoutError):
            with self.assertRaises(TimeoutError):
                await self.c.sync()
            self.assertEqual(self.c.store.all(), [])
