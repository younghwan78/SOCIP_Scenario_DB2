"""A2UI 1.0 inline surfaces, constrained to a read-only ScenarioDB catalog."""

from __future__ import annotations

import math
from typing import Any, Literal, TypeGuard

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from scenario_db.api.schemas.scenario_whatif import WhatIfScope
from scenario_db.db.models.evidence import Evidence

CATALOG = "urn:scenariodb:review:1"
UNITS = {
    "fps": "fps",
    "fps_effective": "fps",
    "period_ms": "ms",
    "latency_ms": "ms",
    "frame_latency_ms": "ms",
    "modeled_power_mw": "mW",
    "total_power_mw": "mW",
    "cpu_power_mw": "mW",
    "ip_power_mw": "mW",
    "memory_power_mw": "mW",
    "bw_mbs": "MB/s",
    "total_bw_mbs": "MB/s",
    "hw_time_max_ms": "ms",
    "lme_busy_pct": "%",
    "buffer_peak_bytes": "bytes",
}
Sources = dict[str, dict[str, Any]]


class View(BaseModel):
    model_config = ConfigDict(extra="forbid")
    component: Literal["Metrics", "Bars", "Table", "Timeline"]
    title: str = Field(min_length=1, max_length=120)
    refs: list[str] = Field(min_length=1, max_length=32)


def numeric(value: Any) -> TypeGuard[float | int]:
    return type(value) in (int, float) and -1e20 < value < 1e20 and math.isfinite(value)


def metrics(values: dict, prefix: str, source: str) -> Sources:
    data: Sources = {}
    for key, unit in UNITS.items():
        v = values.get(key)
        stats = {k: v.get(k) for k in ("mean", "p95", "max")} if isinstance(v, dict) else {"": v}
        for stat, val in stats.items():
            if numeric(val):
                name = f"{key}.{stat}" if stat else key
                data[f"{prefix}.{name}"] = dict(label=name, value=val, unit=unit, source=source)
    return data


def evidence_sources(db: Session, scope: WhatIfScope) -> Sources:
    # Never send file paths, free-form trace details or raw capture data to a session.
    rows = db.execute(
        select(
            Evidence.id,
            Evidence.kind,
            Evidence.yaml_sha256,
            Evidence.provenance,
            Evidence.kpi,
            Evidence.timeline_events,
        )
        .where(
            Evidence.project_ref == scope.project_ref,
            Evidence.scenario_ref == scope.scenario_id,
            Evidence.variant_ref == scope.variant_id,
        )
        .order_by(Evidence.measured_at.desc().nullslast(), Evidence.id)
        .limit(5)
    )
    data: Sources = {}
    for idx, row in enumerate(rows):
        provenance = row.provenance or {}
        kind = "simulation" if row.kind == "evidence.simulation" else "measurement (출처 확인 필요)"
        if "synth" in row.id.lower() or any(
            "synth" in str(provenance.get(key)).lower()
            for key in ("collection_method", "device_id")
        ):
            kind = "합성 fixture"
        source = f"{kind} · {row.id} · {row.yaml_sha256[:12]}"
        data.update(metrics(row.kpi or {}, f"e{idx}", source))
        events = row.timeline_events or []
        if not isinstance(events, list):
            continue
        for n, event in enumerate(events[:64]):
            if not isinstance(event, dict):
                continue
            start, end = event.get("start_ms"), event.get("end_ms")
            if numeric(start) and numeric(end) and 0 <= start <= end:
                data[f"e{idx}.event{n}"] = dict(
                    label=str(event.get("task_id") or event.get("node_id") or n)[:100],
                    value=end - start,
                    start=start,
                    end=end,
                    unit="ms",
                    source=source,
                )
    return data


def surface(uid: str, views: list[View], sources: Sources) -> dict:
    components: list[dict] = [
        {"id": "root", "component": "Column", "children": [f"v{i}" for i in range(len(views))]}
    ]
    for i, view in enumerate(views):
        if any(key not in sources for key in view.refs):
            raise HTTPException(422, "Unknown evidence reference")
        items = [sources[key] for key in view.refs]
        if view.component == "Bars" and (
            len({it["unit"] for it in items}) != 1 or any(it["value"] < 0 for it in items)
        ):
            raise HTTPException(422, "Bars require one unit and non-negative values")
        if view.component == "Timeline" and (
            any("start" not in it for it in items) or len({it["source"] for it in items}) != 1
        ):
            raise HTTPException(422, "Timeline requires events from one trace")
        components.append(
            {"id": f"v{i}", "component": view.component, "title": view.title, "rows": items}
        )
    return {
        "version": "1.0",
        "createSurface": {"catalogId": CATALOG, "surfaceId": uid, "components": components},
    }
