from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, literal_column
from sqlalchemy.exc import NoResultFound
from sqlalchemy.orm import Session, defer
from sqlalchemy.sql.elements import ColumnClause

from scenario_db.api.deps import get_db
from scenario_db.api.pagination import apply_sort, validate_sort_column
from scenario_db.api.schemas.common import PagedResponse
from scenario_db.api.schemas.evidence import (
    EVIDENCE_HEAVY_FIELDS,
    EvidenceResponse,
    EvidenceSummaryResponse,
)
from scenario_db.comparison.evidence import compare_prediction_measurement
from scenario_db.db.models.evidence import Evidence

router = APIRouter(tags=["evidence"])


@router.get("/evidence/summary", response_model=list[dict])
def evidence_summary(
    groupby: str = Query("sw_version_hint", description="쉼표 구분 컬럼 (sw_version_hint, overall_feasibility)"),
    db: Session = Depends(get_db),
):
    """Evidence 집계 요약. groupby 컬럼별 count."""
    ALLOWED = {"sw_version_hint", "overall_feasibility"}
    cols = [c.strip() for c in groupby.split(",")]
    invalid = set(cols) - ALLOWED
    if invalid:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid groupby columns: {invalid}. Allowed: {ALLOWED}",
        )

    from sqlalchemy import func
    group_cols = [getattr(Evidence, col) for col in cols]
    rows = (
        db.query(*group_cols, func.count().label("count"))
        .group_by(*group_cols)
        .all()
    )
    result = []
    for row in rows:
        d = {col: getattr(row, col) for col in cols}
        d["count"] = row.count
        result.append(d)
    return result


def _summary_query(query):
    """Only SQL inspects deferred JSONB values; ORM access raises on lazy load."""
    metadata = []
    for name in EVIDENCE_HEAVY_FIELDS:
        column = getattr(Evidence, name)
        metadata.extend((name, func.jsonb_build_object(
            "present", column.is_not(None) & (func.jsonb_typeof(column) != "null"),
            "bytes", func.coalesce(func.pg_column_size(column), 0),
        )))
    return query.options(*(
        defer(getattr(Evidence, name), raiseload=True) for name in EVIDENCE_HEAVY_FIELDS
    )).add_columns(func.jsonb_build_object(*metadata).label("heavy"), _TRACE_INDEX.label("trace_index"))


def _js_truthy(field: str) -> str:
    """SQL for JavaScript truthiness of ``x->'<field>'`` (``!!value`` in the UI): false, 0, "" and null are false."""
    v = f"x->'{field}'"
    return (
        f"(CASE jsonb_typeof({v}) "
        f"WHEN 'string' THEN {v} #>> '{{}}' <> '' "
        f"WHEN 'number' THEN ({v} #>> '{{}}')::numeric <> 0 "
        f"WHEN 'boolean' THEN ({v} #>> '{{}}')::boolean "
        f"WHEN 'object' THEN true WHEN 'array' THEN true "
        f"ELSE false END)"
    )


# The list views' trace ranking / labels / full-stack test, computed in SQL so the events are not transferred.
# Each value follows the UI's own rule over the events (``traceIndex`` in ui/src/lib/api.ts): distinct counts
# compare JSON values (0 and 0.0 are one frame, "0" another), and node / layer tests use JS truthiness.
_TRACE_INDEX: ColumnClause[Any] = literal_column(
    "(SELECT jsonb_build_object("
    "'events', count(*), "
    f"'nodes', coalesce(jsonb_agg(DISTINCT x->>'node_id') FILTER (WHERE {_js_truthy('node_id')}), '[]'::jsonb), "
    "'frames', count(DISTINCT x->'frame_index') FILTER (WHERE jsonb_typeof(x->'frame_index') <> 'null'), "
    # like a JS Set of frame_index: every distinct JSON value (an explicit null included) plus one for
    # events without the field
    "'frame_values', count(DISTINCT x->'frame_index') + coalesce(max(CASE WHEN x ? 'frame_index' THEN 0 ELSE 1 END), 0), "
    f"'layered', coalesce(bool_or({_js_truthy('layer')}), false)) "
    "FROM jsonb_array_elements(CASE WHEN jsonb_typeof(evidence.timeline_events) = 'array' "
    "THEN evidence.timeline_events ELSE '[]'::jsonb END) AS x)"
)


@router.get(
    "/evidence",
    response_model=PagedResponse[EvidenceSummaryResponse] | PagedResponse[EvidenceResponse],
)
def list_evidence(
    scenario_ref: str | None = Query(None),
    variant_ref: str | None = Query(None),
    project_ref: str | None = Query(None, description="project_ref 필터"),
    kind: str | None = Query(None, description="evidence.simulation | evidence.measurement"),
    execution_path_id: str | None = Query(None),
    sw_version: str | None = Query(None, description="sw_version_hint 필터"),
    feasibility: str | None = Query(None, description="overall_feasibility 필터"),
    limit: int = Query(50, ge=1, le=1000),
    offset: int = Query(0, ge=0),
    sort_by: str | None = Query(None),
    sort_dir: str = Query("asc"),
    view: Literal["full", "summary"] = Query("full"),
    db: Session = Depends(get_db),
):
    """Evidence 목록 조회. 다중 필터 지원."""
    sort_by = validate_sort_column(Evidence, sort_by)
    q = db.query(Evidence)
    if scenario_ref is not None:
        q = q.filter(Evidence.scenario_ref == scenario_ref)
    if variant_ref is not None:
        q = q.filter(Evidence.variant_ref == variant_ref)
    if project_ref is not None:
        q = q.filter(Evidence.project_ref == project_ref)
    if kind is not None:
        q = q.filter(Evidence.kind == kind)
    if execution_path_id is not None:
        q = q.filter(Evidence.execution_path_id == execution_path_id)
    if sw_version is not None:
        q = q.filter(Evidence.sw_version_hint == sw_version)
    if feasibility is not None:
        q = q.filter(Evidence.overall_feasibility == feasibility)
    q = apply_sort(q, Evidence, sort_by, sort_dir)
    if view == "summary":
        total = q.with_entities(func.count(Evidence.id)).order_by(None).scalar()
        rows = _summary_query(q).offset(offset).limit(limit).all()
        items = [
            EvidenceSummaryResponse.model_validate({
                **{name: getattr(row, name) for name in EvidenceSummaryResponse.model_fields
                   if name not in ("heavy", "trace_index")},
                "heavy": heavy,
                "trace_index": trace,
            })
            for row, heavy, trace in rows
        ]
        return PagedResponse[EvidenceSummaryResponse].from_items(items, total, limit, offset)
    return PagedResponse.from_query(q, limit=limit, offset=offset)


@router.get("/evidence/{evidence_id}", response_model=EvidenceResponse)
def get_evidence(evidence_id: str, db: Session = Depends(get_db)):
    row = db.query(Evidence).filter_by(id=evidence_id).one_or_none()
    if row is None:
        raise NoResultFound(f"Evidence '{evidence_id}' not found")
    return row


def _pick_latest(q) -> Evidence | None:
    """비교용 evidence 선택 정책: measured_at(실측) → run_info.timestamp(시뮬) 최신 우선.

    시뮬레이션 evidence는 measured_at이 항상 NULL이므로 run_info.timestamp를
    2차 키로 써야 '최신'이 시간순이 된다(없으면 id 역순으로 퇴화하던 버그 수정).
    ISO-8601 문자열은 사전순 정렬이 시간순과 일치한다.
    """
    return q.order_by(
        Evidence.measured_at.desc().nulls_last(),
        Evidence.run_info["timestamp"].astext.desc().nullslast(),
        Evidence.id.desc(),
    ).first()


@router.get("/compare/evidence", response_model=dict)
def compare_evidence(
    variant: str = Query(..., description="variant_ref"),
    sw1: str = Query(..., description="첫 번째 sw_version_hint"),
    sw2: str = Query(..., description="두 번째 sw_version_hint"),
    scenario_ref: str | None = Query(None, description="scenario_ref 필터 — variant id는 scenario 간 중복 가능하므로 지정 권장"),
    project_ref: str | None = Query(None, description="project_ref 필터"),
    kind: str | None = Query(None, description="evidence.simulation | evidence.measurement"),
    db: Session = Depends(get_db),
):
    """두 SW 버전의 Evidence KPI 비교. 각 SW 버전에서 최신 evidence를 선택한다."""
    def _fetch(sw: str) -> EvidenceResponse | None:
        q = db.query(Evidence).filter_by(variant_ref=variant, sw_version_hint=sw)
        if scenario_ref is not None:
            q = q.filter(Evidence.scenario_ref == scenario_ref)
        if project_ref is not None:
            q = q.filter(Evidence.project_ref == project_ref)
        if kind is not None:
            q = q.filter(Evidence.kind == kind)
        row = _pick_latest(q)
        return EvidenceResponse.model_validate(row) if row else None

    e1 = _fetch(sw1)
    e2 = _fetch(sw2)
    return {
        sw1: e1.model_dump() if e1 else None,
        sw2: e2.model_dump() if e2 else None,
    }


@router.get("/compare/variants", response_model=dict)
def compare_variants(
    ref1: str = Query(..., description="{scenario_id}::{variant_id}"),
    ref2: str = Query(..., description="{scenario_id}::{variant_id}"),
    project_ref: str | None = Query(None, description="project_ref 필터"),
    kind: str | None = Query(None, description="evidence.simulation | evidence.measurement"),
    db: Session = Depends(get_db),
):
    """두 variant의 최신 Evidence KPI 비교. ref의 scenario_id로 필터링한다."""
    def _parse(ref: str):
        if "::" not in ref:
            raise HTTPException(status_code=400, detail=f"ref 형식: {{scenario_id}}::{{variant_id}} — got: {ref!r}")
        sid, vid = ref.split("::", 1)
        return sid, vid

    sid1, vid1 = _parse(ref1)
    sid2, vid2 = _parse(ref2)

    def _fetch(sid: str, vid: str) -> EvidenceResponse | None:
        q = db.query(Evidence).filter_by(scenario_ref=sid, variant_ref=vid)
        if project_ref is not None:
            q = q.filter(Evidence.project_ref == project_ref)
        if kind is not None:
            q = q.filter(Evidence.kind == kind)
        row = _pick_latest(q)
        return EvidenceResponse.model_validate(row) if row else None

    return {
        ref1: _fetch(sid1, vid1),
        ref2: _fetch(sid2, vid2),
    }


@router.get("/compare/prediction-measurement", response_model=dict)
def compare_prediction_measurement_by_id(
    prediction_id: str = Query(...),
    measurement_id: str = Query(...),
    db: Session = Depends(get_db),
):
    prediction = db.query(Evidence).filter_by(id=prediction_id).one_or_none()
    if prediction is None:
        raise HTTPException(status_code=404, detail=f"Prediction evidence '{prediction_id}' not found")
    if prediction.kind != "evidence.simulation":
        raise HTTPException(status_code=400, detail="prediction_id must reference evidence.simulation")

    measurement = db.query(Evidence).filter_by(id=measurement_id).one_or_none()
    if measurement is None:
        raise HTTPException(status_code=404, detail=f"Measurement evidence '{measurement_id}' not found")
    if measurement.kind != "evidence.measurement":
        raise HTTPException(status_code=400, detail="measurement_id must reference evidence.measurement")

    prediction_doc = EvidenceResponse.model_validate(prediction).model_dump()
    measurement_doc = EvidenceResponse.model_validate(measurement).model_dump()
    return compare_prediction_measurement(prediction_doc, measurement_doc)


from scenario_db.api.auth import require_roles
from scenario_db.api.services.timing_profiles import TimingProfileRequest, prepare_timing_profile
from scenario_db.models.evidence.profiling import MeasuredTimingProfile


@router.post('/evidence/{evidence_id}/timing-profile', response_model=MeasuredTimingProfile,
             dependencies=[Depends(require_roles('analyst', 'writer', 'admin'))])
def timing_profile(evidence_id: str, request: TimingProfileRequest, db: Session = Depends(get_db)):
    try:
        return prepare_timing_profile(db, evidence_id, request)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
