from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from typing import Literal

from pydantic import BaseModel, Field, SecretStr, model_validator
from pydantic.aliases import AliasChoices
from pydantic_settings import BaseSettings


ApiRole = Literal["reader", "analyst", "writer", "admin"]


class ApiPrincipalSettings(BaseModel):
    secret: SecretStr
    roles: set[ApiRole] = Field(min_length=1)


class Settings(BaseSettings):
    # SCENARIO_DB_DATABASE_URL 우선, 없으면 DATABASE_URL 읽음 (기존 .env 호환)
    database_url: str = Field(
        validation_alias=AliasChoices("SCENARIO_DB_DATABASE_URL", "DATABASE_URL"),
    )
    api_port: int = 8000
    cors_origins: list[str] = ["http://localhost:8501", "http://localhost:3000"]
    log_level: str = "INFO"
    # Structured request/SQL timings only; no middleware or DB hooks when disabled.
    performance_log_enabled: bool = False
    db_pool_size: int = 10
    db_max_overflow: int = 20
    report_dir: str = "output_simulation"
    allow_custom_report_dir: bool = False
    # Internal ops endpoints (/api/v1/admin/*) — default off; enable only on
    # trusted networks (VPN) via SCENARIO_DB_ADMIN_ENDPOINTS_ENABLED=true.
    admin_endpoints_enabled: bool = False
    # /query/facets response cache TTL in seconds. 0 disables the cache;
    # write apply invalidates it regardless of TTL.
    query_facets_cache_ttl_seconds: float = 0.0
    # Per-worker decision-rule cache maximum staleness. 0 refreshes on every
    # rule-dependent request; a small positive value bounds multi-worker drift.
    rule_cache_ttl_seconds: float = 5.0
    # Architecture Query materializes effective topology facts in Python after
    # SQL prefiltering. These bounds prevent an unscoped request from turning
    # into an unbounded process-memory scan.
    query_max_candidates: int = Field(default=5_000, ge=1)
    query_max_evidence_rows: int = Field(default=20_000, ge=1)
    query_max_issue_rows: int = Field(default=5_000, ge=1)
    query_facets_max_candidates: int = Field(default=10_000, ge=1)
    # Existing per-worker controls remain unchanged. Optional global limits share
    # OS file-lock slots between API processes on one host/local filesystem.
    execution_budget_dir: str | None = None
    simulation_global_max_concurrent_runs: int = Field(default=0, ge=0)
    exploration_global_max_concurrent_requests: int = Field(default=0, ge=0)
    simulation_max_concurrent_runs: int = Field(default=2, ge=1)
    # What-if sweep jobs run in their own per-process pool so a long sweep never holds the interactive
    # simulation slots (What-if ask / CPU / Timing Budget keep answering while a job runs)
    whatif_job_max_concurrent: int = Field(default=1, ge=1)
    whatif_job_checkpoint_seconds: float = Field(default=2.0, ge=0, le=60)
    # CPU growth sweep: worker processes for the per-point rebalance (0 = min(cpu_count, 8); 1 = in-process)
    cpu_sweep_workers: int = Field(default=0, ge=0)
    simulation_max_timeline_frames: int = Field(default=120, ge=1)
    simulation_max_workloads: int = Field(default=1_000, ge=1)
    simulation_max_port_transfers: int = Field(default=5_000, ge=1)
    simulation_max_timeline_tasks: int = Field(default=5_000, ge=1)
    simulation_max_timeline_edges: int = Field(default=10_000, ge=1)
    exploration_max_concurrent_requests: int = Field(default=2, ge=1)
    exploration_max_request_bytes: int = Field(default=1_000_000, ge=1)
    exploration_max_cases: int = Field(default=500, ge=1)
    # Natural-language What-if: in-house OpenAI-compatible chat completions endpoint (base URL incl. /v1,
    # e.g. http://llm.internal/v1). Unset = the UI offers the condition builder only.
    whatif_llm_base_url: str | None = None
    # Optional private conversations. Each project/subject has a separate session secret.
    review_database_url: SecretStr | None = None
    review_access: dict[str, dict[str, SecretStr]] = Field(default_factory=dict)
    # Pilot without personal keys / SSO (auth disabled): a self-declared recorder ID opens conversations in
    # the review projects. It only sorts conversations per ID; it is not access control.
    review_declared_ids: bool = False
    # One operator Claude Code session per project serves every user's queued turns (project -> session secret).
    review_operator: dict[str, SecretStr] = Field(default_factory=dict)
    whatif_llm_api_key: SecretStr | None = None
    whatif_llm_model: str = ""
    whatif_llm_timeout_s: float = Field(default=15.0, gt=0, le=120)
    # response_format={"type":"json_object"}; retried without it when the server rejects the field
    whatif_llm_json_mode: bool = True
    # Opt in to releasing simulation admission during natural-language LLM I/O.
    # False preserves the original whole-request capacity/429 timing.
    whatif_release_compute_slot_during_llm: bool = False
    # Optional exact-input pure-result reuse. Never caches DB scope/access checks.
    whatif_case_cache_entries: int = Field(default=0, ge=0, le=256)
    whatif_case_cache_ttl_seconds: float = Field(default=60, gt=0, le=600)
    # API authentication is deny-by-default. Prefer role-bearing principals:
    # {"architect@example.com":{"secret":"...","roles":["writer"]}}.
    api_principals: dict[str, ApiPrincipalSettings] = Field(default_factory=dict)
    # Deprecated compatibility path. Legacy keys receive all protected-operation
    # roles so existing deployments can migrate without an outage.
    mutation_api_keys: dict[str, SecretStr] = Field(default_factory=dict)
    # Explicit local-development escape hatch. Never enable on a shared host.
    mutation_auth_disabled: bool = False

    model_config = {"env_prefix": "SCENARIO_DB_", "env_file": ".env", "extra": "ignore"}

    @model_validator(mode="after")
    def _shared_execution_budget(self) -> Settings:
        if self.simulation_global_max_concurrent_runs or self.exploration_global_max_concurrent_requests:
            if not self.execution_budget_dir or not Path(self.execution_budget_dir).is_absolute():
                raise ValueError("global execution limits require an absolute execution_budget_dir")
        return self


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
