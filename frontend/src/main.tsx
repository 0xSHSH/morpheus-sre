import { Terrain } from "./Terrain";
import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  Layers,
  Settings2,
  Play,
  CheckCircle2,
  Clock3,
  Radio,
  Search,
  ArrowUpRight,
  Download,
  X,
  ArrowLeft,
  Send,
  ChevronRight,
  Terminal,
  TriangleAlert,
  Server,
  Database,
} from "lucide-react";
import "./style.css";
type Row = {
  id: string;
  source: string;
  title: string;
  service: string;
  status: string;
  severity: string;
  detected_at: number;
  resolved_at: number | null;
  series: number[];
  error_rate: number | null;
  root_cause: string;
  recommendation: string;
  steps: { at: number; title: string; detail: string }[];
  notes: { text: string; at: number }[];
};
type Info = {
  live: boolean;
  running: boolean;
  checked: number | null;
  error: string;
  source: string;
  database: string;
  gemini: boolean;
  mcp: boolean;
  notifications: boolean;
  scenarios: Record<string, string[]>;
};
const clock = (v: number) => new Date(v * 1000).toLocaleTimeString("en-GB");
const date = (v: number) =>
  new Date(v * 1000).toLocaleString("en-GB", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const duration = (n: number) =>
  n >= 60
    ? Math.floor(n / 60) + "m " + Math.round(n % 60) + "s"
    : Math.round(n) + "s";
async function api(path: string, post = false, body?: object) {
  const res = await fetch("/api/v1/" + path, {
    method: post ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok)
    throw Error(
      typeof data.detail === "string"
        ? data.detail
        : "Check your input and retry.",
    );
  return data;
}
function UTCClock() {
  const [now, set] = useState(new Date());
  useEffect(() => {
    const timer = setInterval(() => set(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <time>{now.toISOString().slice(11, 19)} UTC</time>;
}
function Trace({ r }: { r: Row }) {
  if (!r.series.length) return null;
  const max = Math.max(...r.series, 1);
  return (
    <svg
      aria-label="Latency trend"
      className={"trace " + r.severity}
      viewBox="0 0 80 32"
    >
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
        points={r.series
          .map((n, i) =>
            [
              (i * 79) / Math.max(1, r.series.length - 1),
              30 - (n * 27) / max,
            ].join(","),
          )
          .join(" ")}
      />
    </svg>
  );
}
function Chart({ r }: { r: Row }) {
  const [index, point] = useState<number | null>(null);
  if (!r.series.length) return null;
  const last = r.series.length - 1,
    pos = Math.min(index ?? last, last);
  const x = (pos * 500) / Math.max(last, 1);
  const max = Math.max(...r.series, 1),
    pts = r.series
      .map((v, i) =>
        [(i * 500) / Math.max(1, last), 100 - (93 * v) / max].join(","),
      )
      .join(" ");
  return (
    <div className="chart">
      <div className="line">
        <span>
          p95 latency ·{" "}
          {index === null
            ? "simulated samples"
            : "sample " + (pos + 1) + " / " + (last + 1)}
        </span>
        <b>{r.series[pos].toLocaleString()} ms</b>
      </div>
      <svg
        role="slider"
        tabIndex={0}
        aria-label="Simulated latency sample"
        aria-valuemin={1}
        aria-valuemax={last + 1}
        aria-valuenow={pos + 1}
        aria-valuetext={r.series[pos] + " ms"}
        onPointerMove={(e) => {
          const b = e.currentTarget.getBoundingClientRect();
          point(
            Math.max(
              0,
              Math.min(
                last,
                Math.round(((e.clientX - b.left) * last) / b.width),
              ),
            ),
          );
        }}
        onPointerLeave={() => point(null)}
        onBlur={() => point(null)}
        onKeyDown={(e) => {
          if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
            e.preventDefault();
            point(
              e.key === "Home"
                ? 0
                : e.key === "End"
                  ? last
                  : Math.min(
                      last,
                      Math.max(0, pos + (e.key === "ArrowLeft" ? -1 : 1)),
                    ),
            );
          }
        }}
        viewBox="0 0 500 105"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id="fill" x2="0" y2="1">
            <stop stopColor="#39dfbc" stopOpacity=".36" />
            <stop offset="1" stopColor="#39dfbc" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[10, 50, 100].map((y) => (
          <path
            key={y}
            d={"M0 " + y + "H500"}
            stroke="#30323c"
            strokeDasharray="4 5"
          />
        ))}
        <polygon points={"0,105 " + pts + " 500,105"} fill="url(#fill)" />
        <polyline
          points={pts}
          stroke="#56e7c6"
          strokeWidth="2.5"
          fill="none"
          strokeLinejoin="round"
        />
        {index !== null && (
          <path d={`M${x} 0V105`} stroke="#74f9d7" strokeDasharray="4 3" />
        )}
        <circle
          cx={x}
          cy={100 - (93 * r.series[pos]) / max}
          r="5"
          fill="#bcffef"
          stroke="#157b68"
          strokeWidth="2"
        />
      </svg>
      <div className="line">
        <small>Peak {max.toLocaleString()} ms</small>
        <small>Errors {r.error_rate}%</small>
      </div>
    </div>
  );
}
function State({ r }: { r: Row }) {
  return (
    <span className={"state " + r.status}>
      <i />
      {r.status}
    </span>
  );
}
function Detail({
  r,
  full,
  refresh,
}: {
  r: Row;
  full: boolean;
  refresh: () => void;
}) {
  const [note, set] = useState(""),
    [err, error] = useState("");
  const [busy, save] = useState(false);
  return (
    <section className={"panel detail " + (full ? "full" : "")}>
      <div className="line">
        <span className="eyebrow">
          <Terminal size={16} /> Investigation
        </span>
        <a href={full ? "/incidents" : "/incidents/" + r.id}>
          {full ? "All incidents" : "Open report"} <ArrowUpRight size={14} />
        </a>
      </div>
      <div className="meta">
        {r.id} · {r.source} · {r.service}
      </div>
      <h2>{r.title}</h2>
      <div className="tags">
        <State r={r} />
        <small>{date(r.detected_at)}</small>
        {r.resolved_at && (
          <small>{duration(r.resolved_at - r.detected_at)}</small>
        )}
      </div>
      <Chart r={r} />
      {r.root_cause && (
        <>
          <h3>Likely cause</h3>
          <p>{r.root_cause}</p>
        </>
      )}
      {r.recommendation && (
        <>
          <h3>Recommended check</h3>
          <p>{r.recommendation}</p>
        </>
      )}
      <h3>Activity log</h3>
      {r.steps
        .slice()
        .reverse()
        .map((s, i) => (
          <div className="step" key={i}>
            <CheckCircle2 size={15} />
            <div>
              <strong>{s.title}</strong>
              <p>{s.detail}</p>
            </div>
            <small>{clock(s.at)}</small>
          </div>
        ))}
      {full && (
        <>
          <h3>Operator notes</h3>
          {r.notes.map((n, i) => (
            <p key={i}>
              <small>{date(n.at)}</small> · {n.text}
            </p>
          ))}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              save(true);
              try {
                await api("incidents/" + r.id + "/notes", true, { text: note });
                set("");
                error("");
                refresh();
              } catch (e) {
                error(String(e));
              } finally {
                save(false);
              }
            }}
          >
            <input
              aria-label="Operator note"
              value={note}
              onChange={(e) => set(e.target.value)}
              placeholder="Add a handoff note…"
              maxLength={1000}
            />
            <button disabled={!note.trim() || busy}>
              <Send /> Save
            </button>
          </form>
          {err && <p>{err}</p>}
          <a
            className="export"
            href={
              "data:application/json;charset=utf-8," +
              encodeURIComponent(JSON.stringify(r, null, 2))
            }
            download={r.id + ".json"}
          >
            <Download /> Export JSON
          </a>
        </>
      )}
    </section>
  );
}
function App() {
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        document.querySelector("dialog[open]")
      )
        return;
      if (e.key === "/") {
        const input = document.querySelector<HTMLInputElement>(".tools input");
        if (input) {
          e.preventDefault();
          input.focus();
        }
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  const path = location.pathname,
    id = path.split("/")[2],
    settings = path === "/settings",
    list = path === "/incidents";
  const [rows, setRows] = useState<Row[]>([]),
    [info, setInfo] = useState<Info>(),
    [selected, select] = useState(""),
    [filter, tab] = useState("All"),
    [q, search] = useState(""),
    [offline, disconnect] = useState(false),
    [err, error] = useState(""),
    [pending, busy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null),
    seq = useRef(0);
  async function refresh() {
    const version = ++seq.current;
    try {
      const [data, agent] = await Promise.all([
        api("incidents"),
        api("agent/status"),
      ]);
      if (seq.current === version) {
        setRows(data);
        setInfo(agent);
        disconnect(false);
      }
    } catch {
      disconnect(true);
    }
  }
  useEffect(() => {
    refresh();
    const ws = new WebSocket(
      (location.protocol === "https:" ? "wss" : "ws") +
        "://" +
        location.host +
        "/ws",
    );
    ws.onmessage = refresh;
    const t = setInterval(refresh, 5000);
    return () => {
      clearInterval(t);
      ws.close();
    };
  }, []);
  async function action(url: string) {
    busy(true);
    error("");
    try {
      const res = await api(url, true);
      if (res.id) {
        dialog.current?.close();
        if (settings || id) {
          location.assign("/incidents/" + res.id);
          return;
        }
        select(res.id);
        tab("All");
        search("");
      }
      await refresh();
    } catch (e) {
      dialog.current?.close();
      error(String(e));
    } finally {
      busy(false);
    }
  }
  const active = rows.filter((r) =>
      ["Investigating", "Monitoring"].includes(r.status),
    ),
    done = rows.filter((r) => r.resolved_at);
  const visible = rows.filter(
    (r) =>
      (filter === "All" || (filter === "Active" ? active : done).includes(r)) &&
      [r.id, r.service, r.title, r.severity, r.source]
        .join(" ")
        .toLowerCase()
        .includes(q.toLowerCase()),
  );
  const current = id
    ? rows.find((r) => r.id === id)
    : visible.find((r) => r.id === selected) || visible[0];
  const mode = info?.running ? "Polling" : info?.live ? "Paused" : "Demo mode";
  return (
    <>
      <header>
        <nav>
          <a className="brand" href="/">
            <span>
              <svg viewBox="0 0 36 36" fill="none" aria-hidden>
                <path
                  stroke="currentColor"
                  strokeWidth="3.5"
                  strokeLinejoin="round"
                  d="M2 27L10 7L18 27L26 7L34 27M10 27L18 7L26 27"
                />
              </svg>
            </span>
            Morpheus
          </a>
          <div className="links">
            {[
              ["/", "Overview", Activity],
              ["/incidents", "Incidents", Layers],
              ["/settings", "Settings", Settings2],
            ].map(([url, label, Icon]) => (
              <a
                key={String(url)}
                className={
                  path === url || (url === "/incidents" && id) ? "on" : ""
                }
                href={String(url)}
              >
                <Icon size={16} />
                {String(label)}
              </a>
            ))}
          </div>
          <UTCClock />
          <span
            className={"connection " + (offline || info?.error ? "bad" : "")}
          >
            <i />
            {offline
              ? "Offline"
              : info?.error
                ? "Sync failed"
                : info
                  ? mode
                  : "Connecting"}
          </span>
        </nav>
      </header>
      <main>
        {(err || offline || info?.error) && (
          <div role="alert">
            {err || info?.error || "API unavailable. Reconnecting…"}{" "}
            <button
              onClick={() => {
                error("");
                refresh();
              }}
            >
              Retry
            </button>
          </div>
        )}
        {id ? (
          <>
            <a href="/incidents">
              <ArrowLeft /> Back to incidents
            </a>
            {current ? (
              <Detail r={current} full refresh={refresh} />
            ) : (
              <p>{info ? "Incident not found" : "Loading…"}</p>
            )}
          </>
        ) : settings ? (
          <>
            <h1>Settings</h1>
            <p>
              Integration settings are read from your server environment on
              startup.
            </p>
            {info && (
              <section className="panel config">
                <h2>Agent controls</h2>
                <p>
                  Polling checks Dynatrace for open problems. Local simulations
                  always run separately.
                </p>
                <button
                  disabled={!info.live || pending}
                  onClick={() =>
                    action("agent/" + (info.running ? "stop" : "start"))
                  }
                >
                  {info.running ? "Pause" : "Start"} polling
                </button>
                {Object.entries({
                  "Incident store": info.database,
                  Dynatrace: info.live
                    ? "Configured"
                    : "Requires URL and API token",
                  "Last sync": info.checked
                    ? date(info.checked)
                    : "No successful sync",
                  "Telemetry source": info.source || "Awaiting sync",
                  "MCP command": info.mcp ? "Configured" : "Disabled",
                  Gemini: info.gemini ? "Key configured" : "Disabled",
                  "External notifications": info.notifications
                    ? "Opted in"
                    : "Disabled",
                }).map(([k, v]) => (
                  <div key={k} className="line">
                    <span>{k}</span>
                    <b>{v}</b>
                  </div>
                ))}
                <a href="/docs">
                  API documentation <ArrowUpRight />
                </a>
              </section>
            )}
          </>
        ) : (
          <>
            <div className={"hero " + (list ? "simple" : "")}>
              {!list && <Terrain />}
              <div>
                <div className="eyebrow">
                  <Radio size={15} />{" "}
                  {list ? "Incident history" : "Operations console"}
                </div>
                <h1>{list ? "All incidents" : "Incident overview"}</h1>
                <p>
                  {list
                    ? "Search reports and review handoff notes."
                    : info?.live
                      ? "Track live problems and local exercises."
                      : "Trace failures and follow recovery."}
                </p>
                <button
                  disabled={!info || offline}
                  onClick={() => dialog.current?.showModal()}
                >
                  <Play size={16} fill="currentColor" />
                  Simulate incident
                </button>
              </div>
            </div>
            {!list && (
              <div className="stats">
                {[
                  [Layers, "Total incidents", rows.length],
                  [TriangleAlert, "Active", active.length],
                  [CheckCircle2, "Resolved", done.length],
                  [
                    Clock3,
                    "Mean resolution",
                    done.length
                      ? duration(
                          done.reduce(
                            (s, r) => s + r.resolved_at! - r.detected_at,
                            0,
                          ) / done.length,
                        )
                      : "—",
                  ],
                ].map(([I, k, v]: any, i) => (
                  <div key={k}>
                    <span className={"icon i" + i}>
                      <I size={20} />
                    </span>
                    <div>
                      <small>{k}</small>
                      <strong>{info ? v : "—"}</strong>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className={list ? "" : "grid"}>
              <div className="panel queue">
                <div className="line">
                  <h2>
                    <Layers size={17} /> Incident feed
                  </h2>
                  <small>{visible.length} shown</small>
                </div>
                <div className="tools">
                  <div>
                    {["All", "Active", "Resolved"].map((k) => (
                      <button
                        key={k}
                        aria-pressed={k === filter}
                        className={k === filter ? "chosen" : ""}
                        onClick={() => tab(k)}
                      >
                        {k}
                      </button>
                    ))}
                  </div>
                  <label>
                    <Search size={15} />
                    <input
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          search("");
                          e.currentTarget.blur();
                        }
                      }}
                      value={q}
                      onChange={(e) => search(e.target.value)}
                      placeholder="Search incidents"
                      aria-label="Search incidents"
                    />
                    {q ? (
                      <button
                        onClick={() => search("")}
                        aria-label="Clear search"
                      >
                        <X size={13} />
                      </button>
                    ) : (
                      <kbd>/</kbd>
                    )}
                  </label>
                </div>
                {visible.map((r) => (
                  <button
                    key={r.id}
                    className={
                      "row " + (!list && current === r ? "selected" : "")
                    }
                    onClick={() => {
                      if (list) location.assign("/incidents/" + r.id);
                      else {
                        select(r.id);
                        if (innerWidth < 860)
                          document
                            .querySelector(".detail")
                            ?.scrollIntoView({ behavior: "smooth" });
                      }
                    }}
                  >
                    <div>
                      <div className="tags">
                        <span className={"severity " + r.severity}>
                          {r.severity}
                        </span>
                        <small>{r.id}</small>
                        <small>{r.source}</small>
                      </div>
                      <strong>{r.title}</strong>
                      <div className="sub">
                        <Server size={13} />
                        {r.service} · {date(r.detected_at)}
                      </div>
                    </div>
                    <Trace r={r} />
                    <State r={r} />
                    <ChevronRight size={16} />
                  </button>
                ))}
                {!visible.length && (
                  <p className="empty">
                    {!info
                      ? "Connecting…"
                      : rows.length
                        ? "No incidents match these filters."
                        : "No incidents yet. Start a simulation above."}
                  </p>
                )}
              </div>
              {!list && current && (
                <Detail
                  key={current.id}
                  r={current}
                  full={false}
                  refresh={refresh}
                />
              )}
            </div>
          </>
        )}
      </main>
      <dialog ref={dialog} aria-labelledby="scenario-title">
        <div className="line">
          <h2 id="scenario-title">Simulate incident</h2>
          <button aria-label="Close" onClick={() => dialog.current?.close()}>
            <X />
          </button>
        </div>
        <p>Choose a 10-second scenario. No external alerts will be sent.</p>
        {info &&
          Object.entries(info.scenarios).map(([key, [service, title]]) => (
            <button
              className="option"
              key={key}
              disabled={pending}
              onClick={() => action("incidents/simulate?scenario=" + key)}
            >
              {key === "pool" ? (
                <Database />
              ) : key === "cache" ? (
                <Layers />
              ) : (
                <Activity />
              )}
              <div>
                {title}
                <small>{service}</small>
              </div>
              <ChevronRight />
            </button>
          ))}
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
