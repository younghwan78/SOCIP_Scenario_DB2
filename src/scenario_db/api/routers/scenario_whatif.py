"""Explicit What-if operations use the same admission limits and roles as Timing Budget."""
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from scenario_db.api.auth import ApiPrincipal, owner_subjects, require_roles
from scenario_db.api.deps import get_db
from scenario_db.api.resource_limits import admission_slot, enforce_request_size, enforce_timeline_frame_limit
from scenario_db.api.schemas.scenario_whatif import WhatIfAskRequest, WhatIfExperimentRequest, WhatIfModelSettings, WhatIfPlanRequest, WhatIfPreviewRequest, WhatIfScope
from scenario_db.api.services import scenario_whatif as service
from scenario_db.config import get_settings
from scenario_db.api.schemas.scenario_whatif import WhatIfSweepRequest
from scenario_db.api.services import whatif_jobs
from scenario_db.api.services.whatif_sweep import run_sweep

router = APIRouter(prefix="/scenario-whatif", tags=["scenario what-if"])
read_access = require_roles("reader", "analyst", "writer", "admin")
calculate_access = require_roles("analyst", "writer", "admin")


@router.get("/targets")
def targets(project_ref: str = Query(..., min_length=1, max_length=160),
            scenario_id: str = Query(..., min_length=1, max_length=160),
            variant_id: str = Query(..., min_length=1, max_length=160), db: Session = Depends(get_db),
            _principal: ApiPrincipal = Depends(read_access)):
    settings = get_settings()
    with admission_slot("simulation", settings.simulation_max_concurrent_runs):
        return service.targets(db, WhatIfScope(project_ref=project_ref, scenario_id=scenario_id, variant_id=variant_id))


@router.post("/plan")
def plan(request: WhatIfPlanRequest, db: Session = Depends(get_db),
         _principal: ApiPrincipal = Depends(calculate_access)):
    settings = _limits(request)
    with admission_slot("simulation", settings.simulation_max_concurrent_runs):
        return service.plan(db, request)


@router.post("/targets")
def configured_targets(request: WhatIfModelSettings, db: Session = Depends(get_db),
                       _principal: ApiPrincipal = Depends(read_access)):
    return targets_for(request, db)


def targets_for(request: WhatIfModelSettings, db: Session, *, detail: bool = False) -> dict:
    """The /targets body; ``detail`` adds the baseline stage / IP / timeline rows a review question cites."""
    settings = _limits(request)
    scope = WhatIfScope(**request.model_dump(include={"project_ref", "scenario_id", "variant_id"}))
    with admission_slot("simulation", settings.simulation_max_concurrent_runs):
        return service.targets(db, scope, request, detail=detail)


@router.post("/ask")
def ask(request: WhatIfAskRequest, db: Session = Depends(get_db),
        _principal: ApiPrincipal = Depends(calculate_access)):
    """Question (in-house LLM) or builder conditions -> answer: what-if / DVFS level limit search / bottleneck."""
    settings = _limits(request)
    if settings.whatif_release_compute_slot_during_llm and request.changes is None and request.ask is None:
        return service.ask(
            db, request,
            compute_slot=lambda: admission_slot("simulation", settings.simulation_max_concurrent_runs),
            llm_slot=lambda: admission_slot("whatif-llm", settings.simulation_max_concurrent_runs),
        )
    with admission_slot("simulation", settings.simulation_max_concurrent_runs):
        return service.ask(db, request)


def _limits(request):
    settings = get_settings()
    enforce_request_size(request, settings.exploration_max_request_bytes)
    condition = request.preview_request if isinstance(request, WhatIfExperimentRequest) else request
    enforce_timeline_frame_limit(max(condition.options.frames, condition.options.timeline_frames + 4,
                                    condition.config.timeline_frame_count), settings.simulation_max_timeline_frames)
    return settings


@router.post("/preview")
def preview(request: WhatIfPreviewRequest, db: Session = Depends(get_db),
            _principal: ApiPrincipal = Depends(calculate_access)):
    settings = _limits(request)
    with admission_slot("simulation", settings.simulation_max_concurrent_runs):
        return service.preview(db, request)


@router.post("/experiments", status_code=201)
def save(request: WhatIfExperimentRequest, db: Session = Depends(get_db),
         principal: ApiPrincipal = Depends(calculate_access)):
    settings = _limits(request)
    with admission_slot("simulation", settings.simulation_max_concurrent_runs):
        return service.save_experiment(db, request, principal.subject)


@router.get("/experiments")
def experiments(project_ref: str = Query(..., min_length=1, max_length=160),
                scenario_id: str | None = Query(None, min_length=1, max_length=160),
                variant_id: str | None = Query(None, min_length=1, max_length=160),
                limit: int = Query(30, ge=1, le=100), offset: int = Query(0, ge=0),
                db: Session = Depends(get_db), principal: ApiPrincipal = Depends(read_access)):
    return service.list_experiments(db, owner_subjects(principal), project_ref, scenario_id=scenario_id,
                                    variant_id=variant_id, limit=limit, offset=offset)


@router.get("/experiments/{experiment_id}")
def experiment(experiment_id: str, db: Session = Depends(get_db), principal: ApiPrincipal = Depends(read_access)):
    return service.get_experiment(db, experiment_id, owner_subjects(principal))


@router.post("/sweeps")
def sweep(request: WhatIfSweepRequest, db: Session = Depends(get_db),
          _principal: ApiPrincipal = Depends(calculate_access)):
    settings = _limits(request)
    with admission_slot("simulation", settings.simulation_max_concurrent_runs):
        return run_sweep(db, request)


@router.post("/jobs", status_code=202)
def submit_job(request: WhatIfSweepRequest, db: Session = Depends(get_db),
               principal: ApiPrincipal = Depends(calculate_access)):
    settings = _limits(request)
    with admission_slot("simulation", settings.simulation_max_concurrent_runs):
        return whatif_jobs.submit(db, request, principal.subject)


@router.get("/jobs/{job_id}")
def get_job(job_id: str, db: Session = Depends(get_db), principal: ApiPrincipal = Depends(read_access)):
    return whatif_jobs.get(db, job_id, owner_subjects(principal))


@router.post("/jobs/{job_id}/cancel")
def cancel_job(job_id: str, db: Session = Depends(get_db), principal: ApiPrincipal = Depends(calculate_access)):
    return whatif_jobs.cancel(db, job_id, owner_subjects(principal))


@router.post("/jobs/{job_id}/resume", status_code=202)
def resume_job(job_id: str, db: Session = Depends(get_db), principal: ApiPrincipal = Depends(calculate_access)):
    return whatif_jobs.resume(db, job_id, owner_subjects(principal))
