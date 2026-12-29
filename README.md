# Morpheus · SRE incident console

[![Build and test](https://github.com/0xSHSH/morpheus-sre/actions/workflows/ci.yml/badge.svg)](https://github.com/0xSHSH/morpheus-sre/actions/workflows/ci.yml)

Built for the **Google Cloud Rapid Agent Hackathon · Dynatrace Track**. Morpheus gives an on-call engineer a single place to review a problem, inspect evidence, compare past incidents and leave a handoff note.

The default workspace runs locally with three simulated incidents. Optional live polling reads Dynatrace problems. No production remediation runs automatically.

![Morpheus dashboard showing simulated latency, incident history and investigation evidence](docs/overview.png)

## Start in one command

With Docker Compose installed, run this in the repository root.

```sh
docker compose up --build
```

Open [Morpheus](http://127.0.0.1:8765). Stop with `docker compose down`. The history volume survives restarts. The bundled container uses local storage and starts without credentials.

### Without Docker

Use Python 3.12. The repository includes a compiled frontend, so Node.js is only needed for frontend development.

```sh
python -m venv .venv
# macOS or Linux
source .venv/bin/activate
# On Windows PowerShell use .venv\Scripts\Activate.ps1 instead
python -m pip install -r backend/requirements.txt
python run.py
```

## Try an investigation

1. Select **Simulate incident** and choose payment latency, database pool exhaustion or cache misses.
2. Watch the **Active** feed for evidence, matching history and a suggested diagnostic check. Each exercise uses a scripted ten-second timeline.
3. Open the resolved row and select **Open report**. Save an operator note, reload and export JSON for handoff.
4. Search by service, incident ID, severity, source or title. The overview counts all stored incidents, including samples. The mean uses detection-to-resolution time for completed records. Demo times are exercise durations and provide no production benchmark.

| Investigation report | Mobile feed |
| --- | --- |
| <img src="docs/report.png" width="680" alt="Resolution report and timeline"> | <img src="docs/mobile.png" width="260" alt="Filtered mobile feed"> |

## Connect a private test environment

Use the Python launch for optional providers. Copy `.env.example` to `.env` at the repository root, add only the settings you need and restart. Keep all credentials outside Git. Use a clean database and set `SEED_DEMO=false` to exclude samples. For a separate local history set `DB_PATH` to a new SQLite filename.

| Integration | Configuration and behavior |
| --- | --- |
| Dynatrace | Set DYNATRACE_API_URL to the HTTPS tenant origin and DYNATRACE_API_TOKEN to a token with Problems read access. Choose **Settings → Start polling**. The default interval is 60 seconds. Each poll considers up to 50 open problems. Only a confirmed CLOSED problem resolves a live record. |
| MCP | Install `python -m pip install -r backend/optional.txt`. Set MCP_COMMAND to an installed, trusted stdio launcher's executable path. It must accept DT_ENVIRONMENT and DT_API_TOKEN and expose list_problems and execute_dql. Check tool names and Grail permissions on your server. The adapter attempts a 15-minute error count by service name. REST provides problem details and backs up listing on tool failure. |
| Gemini | GOOGLE_API_KEY enables a suggested diagnostic check for live events. A short summary of the problem, service, evidence and previous incident titles goes to Google. Review suggestions before acting. |
| MongoDB | Install the optional requirements and set MONGODB_URI and MONGODB_DATABASE to use the events_v2 collection. SQLite records do not migrate automatically. |
| Slack and GitHub | Only enable ENABLE_NOTIFICATIONS=true if you want new live problems sent externally. Set SLACK_WEBHOOK_URL and/or GITHUB_TOKEN with GITHUB_REPO in owner/repository form. Simulations never send notifications. Delivery is best effort. |

Settings shows configuration state and last sync. A configured key does not prove provider access. Use [API docs](http://127.0.0.1:8765/docs) to inspect the backend.

**Console shortcuts** · Press `/` to search and `Esc` to clear. Hover over a latency chart or focus it and use the left and right arrow keys to inspect samples. `Home` and `End` jump to the first and last samples.

## Development

The React and TypeScript console is bundled by esbuild. FastAPI serves the UI, REST endpoints and WebSocket updates on one port. The client also refreshes every five seconds. Run these commands from the root with Node 22 and the Python environment active.

```sh
npm ci --prefix frontend
npm run build --prefix frontend
python -m unittest discover -s tests -v
```

Commit regenerated frontend/dist alongside source changes. CI rebuilds the bundle, runs isolated tests with temporary databases and mocked provider responses, then starts the Docker service and checks its health.

- [Investigation engine](backend/engine.py) · [Provider adapters](backend/providers.py) · [API and polling](backend/main.py)
- [Console source](frontend/src/main.tsx) · [Regression tests](tests/test_app.py)

## Operational limits

This is a single-worker hackathon application for a trusted local environment. Keep it bound to loopback. It has no account authentication, access roles or retention policy. Plan authentication, secret management, pagination, alert retries and load testing before shared production use. The default demo needs no subscription. Real provider compatibility must be validated with your own authorized tenant.

[MIT license](LICENSE) · [Original project attribution](LICENSE.original)


---

If you found this repository useful, you can support [Shanmukh Sharma’s open-source work](https://buymeacoffee.com/shanmukhsharma).

[![Buy me a coffee](https://img.shields.io/badge/Buy_me_a_coffee-FFDD00?style=flat-square&logo=buymeacoffee&logoColor=000000)](https://buymeacoffee.com/shanmukhsharma)
