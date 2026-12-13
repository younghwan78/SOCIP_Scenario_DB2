"""Queue and transcript invariants using PostgreSQL. No network LLM or worker needed."""

from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, update

from scenario_db.api.deps import get_db
from scenario_db.api.routers import conversations as api
from scenario_db.api.services.conversation_store import MAX_ATTEMPTS, provision, schema, turns
from scenario_db.api.services.scenario_whatif import review_detail
from scenario_db.config import Settings, get_settings

pytestmark = pytest.mark.integration
project = "proj-sm-s947b"
base = f"/conversations/{project}"
session = "session-worker-test-credential-001"
auth = {"X-ScenarioDB-Key-Id": "alice", "X-ScenarioDB-API-Key": "test1"}
other = {"X-ScenarioDB-Key-Id": "bob", "X-ScenarioDB-API-Key": "test2"}
worker = {"X-Review-Session": session}
worker_path = base + "/worker/alice/"


operator = "operator-session-test-credential-0001"


@pytest.fixture
def client(pg, monkeypatch):
    yield from serve(pg, monkeypatch, Settings(
        database_url=pg.get_connection_url(),
        mutation_auth_disabled=False,
        api_principals={
            "alice": {"secret": "test1", "roles": ["analyst"]},
            "bob": {"secret": "test2", "roles": ["analyst"]},
        },
        review_access={project: {"alice": session, "bob": session + "2"}},
    ))


@pytest.fixture
def declared_client(pg, monkeypatch):
    """In-house pilot: no keys / SSO, recorder IDs, one operator session for the project."""
    yield from serve(pg, monkeypatch, Settings(
        database_url=pg.get_connection_url(),
        mutation_auth_disabled=True,
        review_declared_ids=True,
        review_operator={project: operator},
    ))


def serve(pg, monkeypatch, settings):
    engine = create_engine(pg.get_connection_url())
    provision(engine)
    monkeypatch.setattr(api, "review_engine", lambda: engine)
    monkeypatch.setattr(api, "get_settings", lambda: settings)
    monkeypatch.setattr(
        api,
        "targets_for",
        lambda *_, **__: {
            "baseline_hash": "a" * 64,
            "analysis_hash": "b" * 64,
            "baseline": {"metrics": {"fps": 120, "period_ms": 8.333}, "coverage": {}},
            "supported_changes": ["fps"],
            "fps": 120,
            "nodes": [{"id": "lme"}],
            "limitations": [],
            "review_detail": review_detail(report(8.333, 4.0)),
        },
    )
    monkeypatch.setattr(api, "evidence_sources", lambda *_: {})
    app = FastAPI()
    app.include_router(api.router)
    app.dependency_overrides[get_db] = lambda: None
    app.dependency_overrides[get_settings] = lambda: settings
    import scenario_db.api.auth as authentication

    monkeypatch.setattr(authentication, "get_settings", lambda: settings)
    try:
        with TestClient(app) as c:
            yield c
    finally:
        schema.drop_all(engine)
        engine.dispose()


def report(period, hw):
    """A Timing Budget report shaped like the engine's (only the parts review_detail reads)."""
    return {
        "period_ms": period,
        "verdict": {"status": "ok" if hw < period else "fail"},
        "stages": [
            {"id": "rt", "name": "RT", "budget_ms": round(period * 0.9, 3), "hw_ms": hw, "sw_ms": 0.5},
            {"id": "nrt", "name": "NRT", "budget_ms": period, "hw_ms": 1.0, "sw_ms": 2.0, "throughput": "stage"},
        ],
        "ips": [
            {"node": "isp", "stage": "rt", "set_clock_mhz": 400.0 if hw < 6 else 533.0,
             "required_clock_mhz": 380.0, "hw_ms": hw, "power_mw": 50.0},
            {"node": "mfc", "stage": "nrt", "set_clock_mhz": 200.0, "required_clock_mhz": 150.0,
             "hw_ms": 1.0, "power_mw": 20.0},
        ],
        "timeline": [
            {"node": "isp", "type": "hw", "frame": 0, "start_ms": 0.0, "end_ms": hw, "stage": "rt"},
            {"node": "mfc", "type": "hw", "frame": 0, "start_ms": hw, "end_ms": hw + 1.0, "stage": "nrt"},
            {"node": "isp", "type": "hw", "frame": 1, "start_ms": period, "end_ms": period + hw, "stage": "rt"},
        ],
    }


def message(revision=0):
    return dict(
        id=str(uuid4()),
        question="첫 질문" if not revision else "그럼 표로 보여줘",
        revision=revision,
        baseline_hash="a" * 64,
        analysis_hash="b" * 64,
        model=dict(
            project_ref=project,
            scenario_id="uc-cam-recording-e2600",
            variant_id="cam-rec-r1-uhd120",
        ),
    )


def test_followup_reuses_frozen_evidence_and_is_private(client):
    path = base + "/" + str(uuid4())
    post = path + "/messages"
    first = message()
    assert (
        client.post(post, json={**first, "analysis_hash": "d" * 64}, headers=auth).status_code
        == 409
    )
    for _ in range(2):
        assert client.post(post, json=first, headers=auth).status_code == 202
    assert client.get(path, headers=other).status_code == 404
    assert client.get(base, headers=other).json() == []
    assert client.get(base, headers={"X-ScenarioDB-User": "alice"}).status_code == 401
    assert client.post(post, json=message(1), headers=auth).status_code == 409
    assert client.post(base + "/worker/bob/claim", headers=worker).status_code == 403
    for i in [1, 2]:
        if i == 2:
            assert client.post(post, json=message(1), headers=auth).status_code == 202

        def tool(action, **data):
            return client.post(worker_path + action, json=data, headers=worker)

        job = tool("claim").json()
        assert len(job["history"]) == i - 1
        assert not tool("claim").json()["available"]
        token = dict(id=job["id"], lease=job["lease"])
        assert tool("read", **token, seq=1).json()["sources"]["1:base.fps"]["value"] == 120
        payload = dict(**token, text="기준 조건", suggestions=["다음 질문"])

        def view(component, refs):
            return tool(
                "submit", **payload, views=[{"title": "간격", "component": component, "refs": refs}]
            )

        assert view("Html", ["1:base.fps"]).status_code == 422
        assert view("Bars", ["1:base.fps", "1:base.period_ms"]).status_code == 422
        assert view("Metrics", ["1:invented"]).status_code == 422
        assert view("Table" if i == 2 else "Metrics", ["1:base.fps"]).status_code == 200
        assert tool("submit", **payload).status_code == 409
    record = client.get(path, headers=auth).json()
    assert record["revision"] == 2
    components = [r["answer"]["surface"]["createSurface"]["components"][1] for r in record["turns"]]
    assert [b["component"] for b in components] == ["Metrics", "Table"]
    assert components[0]["rows"] == components[1]["rows"]
    assert "lease" not in record["turns"][0]
    assert client.post(
        path + "/manage", headers=auth, json=dict(action="rename", title="대화", revision=2)
    ).is_success
    assert client.get(base, headers=auth).json()[0]["title"] == "대화"
    assert client.post(
        path + "/manage", headers=auth, json=dict(action="delete", revision=2)
    ).is_success
    assert client.get(path, headers=auth).status_code == 404


def test_expiry_and_cancellation_invalidate_session(client):
    path = base + "/" + str(uuid4())
    assert client.post(path + "/messages", json=message(), headers=auth).status_code == 202
    job = client.post(worker_path + "claim", headers=worker).json()
    with api.review_engine().begin() as conn:
        conn.execute(update(turns).where(turns.c.id == job["id"]).values(expires=func.now()))
    again = client.post(worker_path + "claim", headers=worker).json()
    assert again["lease"] != job["lease"]
    payload = dict(id=job["id"], lease=job["lease"], text="late")
    assert client.post(worker_path + "submit", headers=worker, json=payload).status_code == 409
    assert client.post(
        path + "/manage", headers=auth, json=dict(action="cancel", revision=1, turn_id=job["id"])
    ).is_success
    payload["lease"] = again["lease"]
    assert client.post(worker_path + "submit", headers=worker, json=payload).status_code == 409
    assert client.get(path, headers=auth).json()["turns"][0]["state"] == "cancelled"


def test_turn_that_keeps_expiring_fails_and_unblocks_the_thread(client):
    path = base + "/" + str(uuid4())
    assert client.post(path + "/messages", json=message(), headers=auth).status_code == 202
    for attempt in range(1, MAX_ATTEMPTS + 1):
        job = client.post(worker_path + "claim", headers=worker).json()
        assert job["available"], attempt
        with api.review_engine().begin() as conn:
            conn.execute(update(turns).where(turns.c.id == job["id"]).values(expires=func.now()))
    assert client.get(path, headers=auth).json()["turns"][0]["state"] == "failed"
    assert not client.post(worker_path + "claim", headers=worker).json()["available"]
    late = dict(id=job["id"], lease=job["lease"], text="late")
    assert client.post(worker_path + "submit", headers=worker, json=late).status_code == 409
    assert client.post(path + "/messages", json=message(1), headers=auth).status_code == 202


def test_operator_session_serves_every_recorder_id_without_mixing_threads(declared_client):
    c = declared_client
    kim, lee = {"X-ScenarioDB-User": "kim.01"}, {"X-ScenarioDB-User": "lee.02"}
    op_path = base + "/worker/_operator/"
    op = {"X-Review-Session": operator}
    assert c.get(base).status_code == 403  # no recorder ID
    kim_thread, lee_thread = (base + "/" + str(uuid4()) for _ in range(2))
    assert c.post(kim_thread + "/messages", json=message(), headers=kim).status_code == 202
    first = c.post(op_path + "claim", headers=op).json()
    assert first["available"] and first["history"] == []
    ok = dict(id=first["id"], lease=first["lease"], text="kim 답변", suggestions=[])
    assert c.post(op_path + "submit", headers=op, json={**ok, "views": []}).status_code == 200
    assert c.post(lee_thread + "/messages", json=message(), headers=lee).status_code == 202
    assert c.post(kim_thread + "/messages", json=message(1), headers=kim).status_code == 202
    # Oldest first across users; each claim carries only its own thread's history.
    turns_seen = [c.post(op_path + "claim", headers=op).json() for _ in range(2)]
    assert [t["question"] for t in turns_seen] == ["첫 질문", "그럼 표로 보여줘"]
    assert turns_seen[0]["history"] == []
    assert [h["answer"] for h in turns_seen[1]["history"]] == ["kim 답변"]
    assert c.get(kim_thread, headers=lee).status_code == 404
    assert [t["id"] for t in c.get(base, headers=lee).json()] == [lee_thread.rsplit("/", 1)[1]]
    assert c.post(op_path + "claim", headers={"X-Review-Session": operator[:-1] + "x"}).status_code == 403
    # Per-user worker paths stay closed while authentication is disabled.
    assert c.post(base + "/worker/kim.01/claim", headers=op).status_code == 403


def test_session_computation_and_retry_after_calculation(client, monkeypatch):
    path = base + "/" + str(uuid4())
    payload = message()
    assert client.post(path + "/messages", headers=auth, json=payload).status_code == 202
    claim = client.post(worker_path + "claim", headers=worker).json()
    token = {"lease": claim["lease"], "id": claim["id"]}
    data = client.post(worker_path + "read", headers=worker, json=token).json()
    assert [data["sources"][f"1:hypothesis.calls{count}"]["value"] for count in (1, 2, 4)] == [
        120,
        60,
        30,
    ]

    def compute(request, db):
        assert request.query == "" and request.ask == "what_if"
        assert request.expected_analysis_hash == payload["analysis_hash"]
        return {
            "result": {
                "baseline": {"report": report(8.333, 4.0)},
                "candidate": {"metrics": {"fps": 60}, "report": report(16.667, 6.5)},
                "condition_hash": "c" * 64,
            },
            "answer": {},
        }

    monkeypatch.setattr(api, "ask", compute)
    args = {**token, "changes": [{"target": "fps", "value": 60}]}
    response = client.post(worker_path + "calculate", headers=worker, json=args)
    assert response.json()["sources"]["1:" + "c" * 64 + ".fps"]["value"] == 60
    assert client.post(path + "/messages", headers=auth, json=payload).status_code == 202
    assert client.get(path, headers=auth).json()["revision"] == 1
    assert client.get(path, headers=auth).headers["cache-control"] == "private, no-store"


def test_stage_ip_and_timeline_sources_for_baseline_and_condition(client, monkeypatch):
    path = base + "/" + str(uuid4())
    assert client.post(path + "/messages", headers=auth, json=message()).status_code == 202
    claim = client.post(worker_path + "claim", headers=worker).json()
    assert claim["sources"] == {"base": 2, "base.stage": 8, "base.ip": 8, "base.tl": 2, "hypothesis": 3}
    token = {"lease": claim["lease"], "id": claim["id"]}
    stage = client.post(worker_path + "read", headers=worker, json={**token, "prefix": "base.stage"}).json()
    assert stage["sources"]["1:base.stage.rt.slack_ms"] == {
        "label": "RT 여유 · 기준", "value": 3.5, "unit": "ms", "source": "Timing Budget · 기준",
        "note": "여유 = 예산 − HW (예산 = 주기 × (1 − SW margin)); 음수면 초과"}
    summary = client.post(worker_path + "read", headers=worker, json={**token, "prefix": "base"}).json()
    assert sorted(summary["sources"]) == ["1:base.fps", "1:base.period_ms"]   # the group, not everything under it
    assert all(k.startswith("1:base.stage.") for k in stage["sources"])
    assert stage["groups"]["base.ip"] == 8

    def compute(request, db):
        return {
            "result": {
                "baseline": {"report": report(8.333, 4.0)},
                "candidate": {"metrics": {"fps": 60}, "report": report(16.667, 6.5)},
                "condition_hash": "c" * 64,
            },
            "answer": {"headline": "FPS 60: timing 충족"},
        }

    monkeypatch.setattr(api, "ask", compute)
    out = client.post(worker_path + "calculate", headers=worker,
                      json={**token, "changes": [{"target": "fps", "value": 60}]}).json()
    code = "1:" + "c" * 64
    # inline: metrics, stage slack and deltas (cited instead of subtracted); IP rows and timeline by prefix
    assert out["sources"][code + ".stage.rt.slack_ms"]["label"] == "RT 여유 · fps 60"
    assert out["sources"][code + ".delta.stage.rt.slack_ms"]["value"] == pytest.approx(5.0)
    assert out["sources"][code + ".delta.ip.isp.set_clock_mhz"]["value"] == 133.0
    assert code + ".delta.ip.mfc.set_clock_mhz" not in out["sources"]
    assert not any(".ip.isp.power_mw" in k or ".tl." in k for k in out["sources"] if ".delta." not in k)
    assert out["groups"]["c" * 64 + ".tl"] == 2
    tl = client.post(worker_path + "read", headers=worker, json={**token, "prefix": "c" * 64 + ".tl"}).json()
    assert [(r["label"], r["start"], r["end"]) for r in tl["sources"].values()] == [("isp", 0.0, 6.5), ("mfc", 6.5, 7.5)]
    # one trace per Timeline: the baseline and the condition timelines are not mixed
    mixed = [{"component": "Timeline", "title": "x", "refs": ["1:base.tl.0", code + ".tl.0"]}]
    bad = client.post(worker_path + "submit", headers=worker,
                      json={**token, "text": "x", "views": mixed, "suggestions": []})
    assert bad.status_code == 422
    views = [
        {"component": "Table", "title": "단계 여유", "refs": ["1:base.stage.rt.slack_ms", code + ".stage.rt.slack_ms",
                                                          code + ".delta.stage.rt.slack_ms"]},
        {"component": "Timeline", "title": "60fps 첫 프레임", "refs": list(tl["sources"])},
    ]
    done = client.post(worker_path + "submit", headers=worker,
                       json={**token, "text": "RT 여유가 5 ms 늘었습니다.", "views": views, "suggestions": []})
    assert done.status_code == 200
    rows = client.get(path, headers=auth).json()["turns"][0]["answer"]["surface"]["createSurface"]["components"]
    assert [r["label"] for r in rows[1]["rows"]] == ["RT 여유 · 기준", "RT 여유 · fps 60", "RT 여유 변화"]
