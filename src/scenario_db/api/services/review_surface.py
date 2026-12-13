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


DETAIL_GROUPS = ("stage", "ip", "tl", "delta")
_STAGE_FIELDS = (("slack_ms", "여유", "ms"), ("hw_ms", "HW", "ms"), ("sw_ms", "SW", "ms"), ("budget_ms", "예산", "ms"),
                 ("fill_pct", "사용률", "%"))
_IP_FIELDS = (("set_clock_mhz", "설정 clock", "MHz"), ("required_clock_mhz", "필요 clock", "MHz"),
              ("hw_ms", "HW 시간", "ms"), ("standalone_hw_ms", "단독 HW 시간", "ms"), ("power_mw", "전력", "mW"))
# What each value means, so an answer cites it instead of re-deriving it another way. These follow the What-if
# service's stage slack (scenario_whatif.stage_rows); keep them in step when that definition changes.
STAGE_NOTES = {
    "slack_ms": {
        "frame": "여유 = 예산 − HW (예산 = 주기 × (1 − SW margin)); 음수면 초과",
        "pipelined": "여유 = 주기 − 가장 긴 SW 작업 (SW 작업마다 별도 스레드, 단계 전체는 여러 프레임에 걸쳐 겹침); 음수면 초과",
        "stage": "여유 = 주기 − (SW + HW); 음수면 초과",
    },
    "fill_pct": "사용률 = (SW + HW) ÷ 프레임 주기; 파이프라인 단계는 100%를 넘어도 여유가 있을 수 있음",
    "budget_ms": "단계 예산 = 주기 × (1 − SW margin)",
}
IP_NOTES = {
    "set_clock_mhz": "적용 clock: 필요 clock을 DVFS 레벨로 올림하고 공유 domain 최대값을 따름",
    "required_clock_mhz": "이 fps를 처리하는 데 필요한 최소 clock",
    "hw_ms": "프레임당 HW 처리 시간",
    "hw_ms_otf": "OTF 묶음 {group} 전체의 HW 시간 (묶음에서 가장 느린 IP가 결정); 이 IP만의 시간은 단독 HW 시간",
    "standalone_hw_ms": "OTF 묶음 없이 이 IP만의 HW 시간",
}


def _key(value: Any) -> str:
    return str(value).replace(".", "_").replace(":", "_")[:60]


def detail_sources(detail: dict, prefix: str, source: str, tag: str, base: dict | None = None) -> Sources:
    """Stage slack, per-IP rows and the first timeline frame of one case (``review_detail``) as citable sources.

    With ``base`` (the baseline detail) the changes are added under ``{prefix}.delta.*`` so an answer cites a
    difference instead of computing it: every stage slack, and the IPs whose clock or power moved.
    """
    data: Sources = {}

    def put(key: str, label: str, value: Any, unit: str, note: str | None = None, **extra: Any) -> None:
        if numeric(value):
            data[f"{prefix}.{key}"] = dict(label=label[:100], value=round(value, 4), unit=unit, source=source, **extra)
            if note:
                data[f"{prefix}.{key}"]["note"] = note[:200]

    stages = {str(st.get("id")): st for st in detail.get("stages") or [] if isinstance(st, dict) and st.get("id")}
    for sid, st in stages.items():
        name = st.get("name") or sid
        for field, word, unit in _STAGE_FIELDS:
            put(f"stage.{_key(sid)}.{field}", f"{name} {word} · {tag}", st.get(field), unit, stage_note(sid, st, field))
    ips = {str(ip["node"]): ip for ip in detail.get("ips") or [] if isinstance(ip, dict) and ip.get("node")}
    for node, ip in ips.items():
        for field, word, unit in _IP_FIELDS:
            if field == "standalone_hw_ms" and not ip.get("otf_group"):
                continue
            note = IP_NOTES["hw_ms_otf"].format(group=ip["otf_group"]) if field == "hw_ms" and ip.get("otf_group") \
                else IP_NOTES.get(field)
            where = f" [{ip['stage']}]" if ip.get("stage") else ""   # the stage the IP belongs to
            put(f"ip.{_key(node)}.{field}", f"{node}{where} {word} · {tag}", ip.get(field), unit, note)
    for n, event in enumerate(detail.get("timeline") or []):
        start, end = event.get("start_ms"), event.get("end_ms")
        if numeric(start) and numeric(end) and 0 <= start <= end:
            put(f"tl.{n}", str(event.get("node")), end - start, "ms", start=start, end=end)
    if base:
        old_stages = {str(st.get("id")): st for st in base.get("stages") or [] if isinstance(st, dict)}
        for sid, st in stages.items():
            a, b = st.get("slack_ms"), (old_stages.get(sid) or {}).get("slack_ms")
            if numeric(a) and numeric(b):
                put(f"delta.stage.{_key(sid)}.slack_ms", f"{st.get('name') or sid} 여유 변화", a - b, "ms")
        old_ips = {str(ip.get("node")): ip for ip in base.get("ips") or [] if isinstance(ip, dict)}
        for node, ip in ips.items():
            old = old_ips.get(node) or {}
            for field, word, unit, least in (("set_clock_mhz", "설정 clock", "MHz", 0.5), ("power_mw", "전력", "mW", 0.05),
                                             ("hw_ms", "HW 시간", "ms", 0.001)):
                a, b = ip.get(field), old.get(field)
                if numeric(a) and numeric(b) and abs(a - b) >= least:
                    put(f"delta.ip.{_key(node)}.{field}", f"{node} {word} 변화", a - b, unit)
    return data


def stage_note(sid: str, stage: dict, field: str) -> str | None:
    note = STAGE_NOTES.get(field)
    if isinstance(note, dict):
        kind = (stage.get("throughput") or "stage") if sid in ("nrt", "post") else "frame"
        return note.get(kind)
    return note


def group_of(key: str) -> str:
    parts = key.split(".")
    return f"{parts[0]}.{parts[1]}" if len(parts) > 2 and parts[1] in DETAIL_GROUPS else parts[0]


def groups(keys) -> dict[str, int]:
    """Source count per group, e.g. {"base": 9, "base.stage": 20, "base.ip": 96, "e0": 12}: the read prefixes."""
    out: dict[str, int] = {}
    for key in keys:
        g = group_of(key)
        out[g] = out.get(g, 0) + 1
    return out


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
