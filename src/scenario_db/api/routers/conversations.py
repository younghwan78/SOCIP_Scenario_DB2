"""Opt-in user conversations and a separate, per-owner Claude Code tool boundary."""

from __future__ import annotations

import secrets
from datetime import timedelta
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import and_, delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from scenario_db.api.auth import ApiPrincipal, PROTECTED_ROLES, require_roles
from scenario_db.api.deps import get_db
from scenario_db.api.resource_limits import enforce_request_size
from scenario_db.api.routers.scenario_whatif import ask, targets_for
from scenario_db.api.schemas.scenario_whatif import (
    WhatIfAskRequest,
    WhatIfChange,
    WhatIfModelSettings,
)
from scenario_db.api.services.conversation_store import MAX_ATTEMPTS, review_engine, threads, turns
from scenario_db.api.services.review_surface import (
    View,
    detail_sources,
    evidence_sources,
    group_of,
    groups,
    metrics,
    surface,
)
from scenario_db.api.services.scenario_whatif import review_detail
from scenario_db.config import get_settings

BASE_SOURCE = "Timing Budget · 기준"


def private_response(response: Response):
    response.headers["Cache-Control"] = "private, no-store"


router = APIRouter(
    prefix="/conversations/{project}",
    tags=["What-if conversations"],
    dependencies=[Depends(private_response)],
)
T, M = threads.c, turns.c
active = ("queued", "running")
# Worker path subject of the operator session; recorder IDs start with a letter or digit, so no user has it.
OPERATOR = "_operator"


def user(project: str, principal: ApiPrincipal = Depends(require_roles(*PROTECTED_ROLES))) -> str:
    settings = get_settings()
    if principal.source in ("key", "sso"):
        if principal.subject in settings.api_principals and (
            principal.subject in settings.review_access.get(project, {})
            or project in settings.review_operator
        ):
            return principal.subject
    elif settings.review_declared_ids and (
        project in settings.review_access or project in settings.review_operator
    ):
        if principal.source == "declared":
            return principal.subject
        raise HTTPException(403, "상단의 기록자 ID를 입력하면 검토 대화를 사용할 수 있습니다.")
    raise HTTPException(403, "개인 인증과 과제 검토 권한이 필요합니다.")


def secret_matches(token: str, secret) -> bool:
    return bool(
        secret
        and len(secret.get_secret_value()) >= 24
        and secrets.compare_digest(token.encode(), secret.get_secret_value().encode())
    )


def worker(project: str, subject: str, token: str = Header(alias="X-Review-Session")) -> str | None:
    """Per-user session -> that owner; operator session -> None (every owner of the project).
    The operator session is configured explicitly per project and works with authentication disabled."""
    settings = get_settings()
    if subject == OPERATOR:
        if secret_matches(token, settings.review_operator.get(project)):
            return None
        raise HTTPException(403, "Session unavailable")
    secret = settings.review_access.get(project, {}).get(subject)
    member = settings.api_principals.get(subject)
    if (
        settings.mutation_auth_disabled
        or not member
        or not member.roles.intersection(PROTECTED_ROLES)
        or not secret
        or len(secret.get_secret_value()) < 24
        or not secrets.compare_digest(token.encode(), secret.get_secret_value().encode())
    ):
        raise HTTPException(403, "Session unavailable")
    return subject


class Message(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    id: UUID
    revision: int = Field(ge=0)
    question: str = Field(min_length=1, max_length=2000)
    model: WhatIfModelSettings
    baseline_hash: str = Field(pattern="^[a-f0-9]{64}$")
    analysis_hash: str = Field(pattern="^[a-f0-9]{64}$")


class Manage(BaseModel):
    action: Literal["rename", "delete", "cancel"]
    title: str = Field(default="", max_length=100)
    revision: int = Field(ge=0)
    turn_id: UUID | None = None


def owned(project, owner):
    """owner None = the operator session: every conversation of the project. Each claim still carries
    only its own thread's history, so one user's turns never reach another user's answer."""
    if owner is None:
        return T.project == project
    return and_(T.project == project, T.owner == owner)


def give_up(conn, project, owner):
    """End turns whose last session hand-off expired MAX_ATTEMPTS times, so a question that keeps
    failing the session neither loops forever nor blocks the thread."""
    conn.execute(
        update(turns)
        .where(
            M.thread.in_(select(T.id).where(owned(project, owner))),
            M.state == "running",
            M.expires <= func.now(),
            M.attempts >= MAX_ATTEMPTS,
        )
        .values(state="failed", lease=None, expires=None)
    )


def lookup(conn, project, owner, thread_id, lock=False):
    stmt = select(threads).where(owned(project, owner), T.id == str(thread_id))
    row = conn.execute(stmt.with_for_update() if lock else stmt).first()
    if not row:
        raise HTTPException(404, "대화를 찾을 수 없습니다.")
    return row


@router.get("")
def listing(project: str, owner: str = Depends(user)):
    with review_engine().connect() as conn:
        return (
            conn.execute(
                select(T.id, T.title, T.revision, T.updated)
                .where(owned(project, owner))
                .order_by(T.updated.desc())
            )
            .mappings()
            .all()
        )


@router.get("/{thread_id}")
def history(project: str, thread_id: UUID, owner: str = Depends(user)):
    with review_engine().begin() as conn:
        give_up(conn, project, owner)
        thread = lookup(conn, project, owner, thread_id)
        rows = (
            conn.execute(
                select(M.id, M.seq, M.created, M.question, M.basis, M.state, M.answer)
                .where(M.thread == thread.id)
                .order_by(M.seq)
            )
            .mappings()
            .all()
        )
        return {"id": thread.id, "title": thread.title, "revision": len(rows), "turns": rows}


@router.post("/{thread_id}/messages", status_code=202)
def send(
    project: str,
    thread_id: UUID,
    request: Message,
    owner: str = Depends(user),
    db: Session = Depends(get_db),
):
    model = request.model
    if model.project_ref != project:
        raise HTTPException(422, "다른 과제의 기준을 사용할 수 없습니다.")
    target = targets_for(model, db, detail=True)
    if (target["baseline_hash"], target["analysis_hash"]) != (
        request.baseline_hash,
        request.analysis_hash,
    ):
        raise HTTPException(409, "검토 기준이 변경되었습니다. 기준을 새로 불러오세요.")
    sources = metrics(target["baseline"]["metrics"], "base", BASE_SOURCE)
    sources.update(detail_sources(target.get("review_detail") or {}, "base", BASE_SOURCE, "기준"))
    fps = target.get("fps")
    if fps and any(n["id"] == "lme" for n in target.get("nodes", [])):
        for count in (1, 2, 4):
            sources[f"hypothesis.calls{count}"] = {
                "label": f"LME / {count} frame",
                "value": fps / count,
                "unit": "회/s",
                "source": f"가정 · {count}프레임당 1회 · 호출 수만 산출, 점유율·지연 미검증",
            }
    sources.update(evidence_sources(db, model))
    basis = {
        "model": model.model_dump(mode="json", exclude_defaults=True),
        "baseline_hash": request.baseline_hash,
        "analysis_hash": request.analysis_hash,
        "changes": target["supported_changes"],
        "domains": [d["id"] for d in target.get("domains", [])],
        "nodes": [n["id"] for n in target.get("nodes", [])],
        "limitations": target["limitations"],
        "coverage": target["baseline"]["coverage"],
    }
    uid, mid = str(thread_id), str(request.id)
    conflict = HTTPException(409, "다른 질문이 먼저 등록됐습니다. 대화를 갱신하세요.")
    with review_engine().begin() as conn:
        give_up(conn, project, owner)
        if request.revision == 0:
            conn.execute(
                pg_insert(threads)
                .values(id=uid, project=project, owner=owner, title=request.question[:52])
                .on_conflict_do_nothing()
            )
        thread = lookup(conn, project, owner, uid, True)
        old = conn.execute(select(turns).where(M.thread == uid, M.id == mid)).first()
        if (
            old
            and old.question == request.question
            and old.seq == request.revision + 1
            and {k: v for k, v in old.basis.items() if k != "plans"} == basis
        ):
            return {"id": mid}
        if (
            old
            or request.revision != thread.revision
            or conn.scalar(select(M.id).where(M.thread == uid, M.state.in_(active)))
        ):
            raise conflict
        seq = thread.revision + 1
        if not conn.scalar(
            pg_insert(turns)
            .values(
                id=mid,
                thread=uid,
                seq=seq,
                question=request.question,
                basis=basis,
                sources=sources,
                state="queued",
            )
            .on_conflict_do_nothing()
            .returning(M.id)
        ):
            raise conflict
        conn.execute(update(threads).where(T.id == uid).values(revision=seq, updated=func.now()))
    return {"id": mid}


@router.post("/{thread_id}/manage")
def manage(project: str, thread_id: UUID, request: Manage, owner: str = Depends(user)):
    with review_engine().begin() as conn:
        t = lookup(conn, project, owner, thread_id, True)
        if t.revision != request.revision:
            raise HTTPException(409, "먼저 대화를 갱신하세요.")
        if request.action == "delete":
            conn.execute(delete(threads).where(T.id == t.id))
        elif request.action == "rename":
            if not request.title.strip():
                raise HTTPException(422, "제목을 입력하세요.")
            conn.execute(update(threads).where(T.id == t.id).values(title=request.title.strip()))
        else:
            if not conn.scalar(
                update(turns)
                .where(M.thread == t.id, M.id == str(request.turn_id), M.state.in_(active))
                .values(state="cancelled", lease=None, expires=None)
                .returning(M.id)
            ):
                raise HTTPException(409, "이미 종료된 요청입니다.")
    return {"ok": True}


class Lease(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID
    lease: str = Field(min_length=32, max_length=128)


class Answer(Lease):
    text: str = Field(min_length=1, max_length=12000)
    views: list[View] = Field(default_factory=list, max_length=8)
    suggestions: list[str] = Field(default_factory=list, max_length=4)


class Calculation(Lease):
    changes: list[WhatIfChange] = Field(min_length=1, max_length=8)


def leased(conn, project, owner, request: Lease):
    row = conn.execute(
        select(turns)
        .join(threads)
        .where(
            owned(project, owner),
            M.id == str(request.id),
            M.state == "running",
            M.lease == request.lease,
            M.expires > func.now(),
        )
        .with_for_update(of=turns)
    ).first()
    if not row:
        raise HTTPException(409, "Expired or cancelled review")
    return row


@router.post("/worker/{subject}/claim")
def claim(project: str, owner: str | None = Depends(worker)):
    with review_engine().begin() as conn:
        give_up(conn, project, owner)
        row = conn.execute(
            select(turns)
            .join(threads)
            .where(
                owned(project, owner),
                or_(M.state == "queued", and_(M.state == "running", M.expires <= func.now())),
            )
            .order_by(M.created)
            .limit(1)
            .with_for_update(of=turns, skip_locked=True)
        ).first()
        if not row:
            return {"available": False}
        token = secrets.token_hex(24)
        conn.execute(
            update(turns)
            .where(M.id == row.id)
            .values(
                state="running",
                lease=token,
                expires=func.now() + timedelta(minutes=15),
                attempts=M.attempts + 1,
            )
        )
        previous = conn.execute(
            select(M.seq, M.question, M.answer, M.basis)
            .where(M.thread == row.thread, M.seq < row.seq, M.state == "done")
            .order_by(M.seq.desc())
            .limit(8)
        ).all()
        return {
            "available": True,
            "id": row.id,
            "lease": token,
            "question": row.question,
            "basis": row.basis,
            "seq": row.seq,
            # read_review(prefix=...) reads one group, e.g. "base.stage" (stage slack) or "base.ip" (IP clocks)
            "sources": groups(row.sources),
            "history": [
                {
                    "seq": p.seq,
                    "question": p.question,
                    "answer": p.answer["text"][:2000],
                    "model": p.basis["model"],
                }
                for p in reversed(previous)
            ],
        }


class Read(Lease):
    seq: int | None = Field(default=None, ge=1)
    offset: int = Field(default=0, ge=0)
    prefix: str | None = Field(default=None, max_length=160)


@router.post("/worker/{subject}/read")
def read(project: str, request: Read, owner: str | None = Depends(worker)):
    with review_engine().begin() as conn:
        current = leased(conn, project, owner, request)
        row = current
        if request.seq and request.seq != current.seq:
            row = conn.execute(
                select(turns).where(
                    M.thread == current.thread,
                    M.seq == request.seq,
                    M.seq < current.seq,
                    M.state == "done",
                )
            ).first()
            if not row:
                raise HTTPException(404, "Unknown turn")
        prefix = (request.prefix or "").split(":", 1)[-1]
        # a group name ("base", "base.ip") reads just that group; any other prefix reads keys under it
        keys = [k for k in row.sources if group_of(k) == prefix] or [
            k for k in row.sources if k == prefix or k.startswith(prefix + ".")
        ] if prefix else list(row.sources)
        end = request.offset + 40
        return {
            "seq": row.seq,
            "basis": row.basis,
            "question": row.question,
            "answer": row.answer,
            "groups": groups(row.sources),
            "sources": {f"{row.seq}:{k}": row.sources[k] for k in keys[request.offset : end]},
            "next_offset": end if end < len(keys) else None,
        }


def condition_tag(changes: list[WhatIfChange]) -> str:
    """Short label of a condition for table rows, e.g. "fps 30" or "node_clock_mhz msnr 400"."""
    parts = []
    for change in changes:
        c = change.model_dump(exclude_none=True)
        value = next((c[k] for k in ("value", "level", "option", "width") if k in c), "")
        who = c.get("node_id") or c.get("domain") or c.get("stream_id") or ""
        parts.append(" ".join(f"{x:g}" if isinstance(x, float) else str(x) for x in (c["target"], who, value) if x != ""))
    return ", ".join(parts)[:60]


@router.post("/worker/{subject}/calculate")
def calculate(
    project: str, request: Calculation, owner: str | None = Depends(worker), db: Session = Depends(get_db)
):
    with review_engine().begin() as conn:
        current = leased(conn, project, owner, request)
    basis = current.basis
    # Explicit structured changes always skip the LLM, using the same validation and admission slots.
    try:
        query = WhatIfAskRequest.model_validate(
            {
                **basis["model"],
                "ask": "what_if",
                "changes": request.changes,
                "expected_baseline_hash": basis["baseline_hash"],
                "expected_analysis_hash": basis["analysis_hash"],
            }
        )
    except ValidationError as exc:
        raise HTTPException(422, "Invalid What-if changes") from exc
    out = ask(query, db)
    result = out["result"]
    code = result["condition_hash"]
    label = "Timing Budget · 변경 " + code[:12]
    base = review_detail(result["baseline"]["report"])
    extra = metrics(result["candidate"]["metrics"], code, label)
    extra.update(
        detail_sources(
            review_detail(result["candidate"]["report"]), code, label, condition_tag(request.changes), base
        )
    )
    with review_engine().begin() as conn:
        row = leased(conn, project, owner, request)
        plans = row.basis.get("plans", {})
        if len(plans) >= 8 and code not in plans:
            raise HTTPException(422, "Too many candidate changes")
        plans[code] = [
            change.model_dump(mode="json", exclude_none=True) for change in request.changes
        ]
        if not any(group_of(k) == "base.stage" for k in row.sources):
            # questions sent before stage detail existed: the baseline of this calculation fills it in
            extra.update(detail_sources(base, "base", BASE_SOURCE, "기준"))
        conn.execute(
            update(turns)
            .where(M.id == row.id)
            .values(sources={**row.sources, **extra}, basis={**row.basis, "plans": plans})
        )
    # Metrics, stage slack and the deltas inline; per-IP rows and the timeline through read_review(prefix=...).
    inline = {
        f"{row.seq}:{k}": v for k, v in extra.items() if group_of(k) not in (f"{code}.ip", f"{code}.tl")
    }
    return {"answer": out["answer"], "sources": inline, "groups": groups(extra)}


@router.post("/worker/{subject}/submit")
def submit(project: str, request: Answer, owner: str | None = Depends(worker)):
    enforce_request_size(request, 65536)
    if not request.text.strip() or any(len(q) > 300 or not q.strip() for q in request.suggestions):
        raise HTTPException(422, "Invalid review text")
    with review_engine().begin() as conn:
        row = leased(conn, project, owner, request)
        refs = {ref for view in request.views for ref in view.refs}
        seqs = {
            int(ref.split(":")[0])
            for ref in refs
            if ref.split(":")[0].isascii()
            and ref.split(":")[0].isdigit()
            and len(ref.split(":")[0]) < 10
        }
        if len(seqs) > 8:
            raise HTTPException(422, "Up to eight source turns per answer")
        available = {}
        for old in conn.execute(
            select(M.seq, M.sources, M.basis).where(
                M.thread == row.thread,
                M.seq.in_(seqs),
                or_(M.id == row.id, and_(M.seq < row.seq, M.state == "done")),
            )
        ):
            for k, item in old.sources.items():
                ref = f"{old.seq}:{k}"
                if ref in refs:
                    label = f"#{old.seq} · {old.basis['model']['variant_id']} · {item['source']}"
                    available[ref] = {**item, "source": label, "ref": ref}
        answer = {
            "text": request.text,
            "suggestions": request.suggestions,
            "surface": surface(row.id, request.views, available),
        }
        conn.execute(
            update(turns)
            .where(M.id == row.id)
            .values(state="done", answer=answer, lease=None, expires=None)
        )
    return {"ok": True}
