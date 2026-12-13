"""Check that the review value notes still match the engine (run after changing the engine or updating the repo).

Each stage value a review answer cites carries a definition (review_surface.STAGE_NOTES), e.g. "여유 = 예산 − HW".
This runs the What-if baseline of every scenario/variant of the project, recomputes each stage value from its
note and lists the values that no longer follow it. A mismatch means the engine's definition changed: update the
note text and its check in src/scenario_db/api/services/review_surface.py.

    python check_value_notes.py --project proj-sm-s947b                         # every variant of the project
    python check_value_notes.py --project proj-sm-s947b uc-cam-recording-e2600/cam-rec-r1-uhd120

Reads SCENARIO_DB_DATABASE_URL; run with the repository virtualenv (check-notes.ps1 does both).
Exit code 1 when a note does not match, 0 otherwise (variants that cannot be calculated are listed, not failed).
"""

import argparse
import os
import sys

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from scenario_db.api.schemas.scenario_whatif import WhatIfScope
from scenario_db.api.services import scenario_whatif as whatif
from scenario_db.api.services.review_surface import check_stage_notes, stage_kind
from scenario_db.db.models.definition import Scenario, ScenarioVariant


def cases(db: Session, project: str, picked: list[str]) -> list[tuple[str, str]]:
    if picked:
        return [tuple(p.split("/", 1)) for p in picked]
    rows = db.execute(
        select(ScenarioVariant.scenario_id, ScenarioVariant.id)
        .join(Scenario, Scenario.id == ScenarioVariant.scenario_id)
        .where(Scenario.project_ref == project)
        .order_by(ScenarioVariant.scenario_id, ScenarioVariant.id)
    )
    return [(r[0], r[1]) for r in rows]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--project", required=True)
    parser.add_argument("cases", nargs="*", help="scenario/variant (default: every variant of the project)")
    args = parser.parse_args()
    engine = create_engine(os.environ["SCENARIO_DB_DATABASE_URL"])
    stale = checked = skipped = 0
    with Session(engine) as db:
        for scenario, variant in cases(db, args.project, args.cases):
            scope = WhatIfScope(project_ref=args.project, scenario_id=scenario, variant_id=variant)
            try:
                detail = whatif.targets(db, scope, detail=True)["review_detail"]
            except Exception as exc:  # noqa: BLE001 - a variant without model data is reported, not fatal
                skipped += 1
                print(f"-  {scenario}/{variant}: 계산 불가 ({type(exc).__name__}: {str(exc)[:120]})")
                db.rollback()
                continue
            checked += 1
            problems = check_stage_notes(detail["stages"], detail["period_ms"], detail["sw_margin"])
            if not detail["stages"]:
                problems = ["단계 여유를 읽지 못함 (stage_rows / 보고서 stages 형식 확인)"]
            kinds = ", ".join(f"{s['id']}={stage_kind(str(s['id']), s)}" for s in detail["stages"])
            print(f"{'OK' if not problems else 'NG'} {scenario}/{variant} ({kinds})")
            for line in problems:
                print(f"     {line}")
            stale += bool(problems)
    print(f"\n{checked}개 확인, 문구 불일치 {stale}개, 계산 불가 {skipped}개")
    return 1 if stale else 0


if __name__ == "__main__":
    sys.exit(main())
