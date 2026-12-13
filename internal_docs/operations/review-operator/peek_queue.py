"""Print how many review turns wait for one project's operator session (0 when idle).

Counts queued turns and running turns whose lease expired, which is what the next claim would take.
Reads REVIEW_DATABASE_URL; run with the repository virtualenv: python peek_queue.py <project>
"""

import os
import sys

from sqlalchemy import create_engine, text

WAITING = text(
    "select count(*) from review_turns t join review_threads h on h.id = t.thread "
    "where h.project = :project and (t.state = 'queued' or (t.state = 'running' and t.expires <= now()))"
)


def main() -> None:
    engine = create_engine(os.environ["REVIEW_DATABASE_URL"], pool_pre_ping=True)
    try:
        with engine.connect() as conn:
            print(conn.execute(WAITING, {"project": sys.argv[1]}).scalar_one())
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
