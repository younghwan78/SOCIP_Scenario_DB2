from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.testclient import TestClient
from pydantic import BaseModel

from scenario_db.api.http_cache import json_response


class _Rows(BaseModel):
    rows: list[str]


def _client() -> TestClient:
    app = FastAPI()
    app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=5)

    @app.get("/rows")
    def rows(request: Request):
        return json_response(request, _Rows(rows=[f"row-{i:04d}" for i in range(400)]))

    return TestClient(app)


def test_body_is_the_model_json_and_the_tag_is_weak():
    r = _client().get("/rows", headers={"Accept-Encoding": "identity"})
    assert r.status_code == 200
    assert r.json() == {"rows": [f"row-{i:04d}" for i in range(400)]}
    assert r.headers["etag"].startswith('W/"')


def test_gzip_and_identity_share_the_weak_tag_and_both_revalidate():
    client = _client()
    gz = client.get("/rows", headers={"Accept-Encoding": "gzip"})
    plain = client.get("/rows", headers={"Accept-Encoding": "identity"})
    assert gz.headers.get("content-encoding") == "gzip"
    assert gz.headers["etag"] == plain.headers["etag"]
    for enc in ("gzip", "identity"):
        again = client.get("/rows", headers={"Accept-Encoding": enc, "If-None-Match": gz.headers["etag"]})
        assert again.status_code == 304 and again.content == b""
        assert again.headers["vary"] == "Accept-Encoding"


def test_strong_form_of_the_tag_also_matches():
    client = _client()
    etag = client.get("/rows").headers["etag"]
    assert client.get("/rows", headers={"If-None-Match": etag.removeprefix("W/")}).status_code == 304


def test_quoted_comma_and_star_are_part_of_one_tag():
    client = _client()
    assert client.get("/rows", headers={"If-None-Match": '"old,*,tag"'}).status_code == 200
    assert client.get("/rows", headers={"If-None-Match": "*"}).status_code == 304


def test_every_if_none_match_line_is_read():
    client = _client()
    etag = client.get("/rows").headers["etag"]
    r = client.get("/rows", headers=[("If-None-Match", '"other"'), ("If-None-Match", etag)])
    assert r.status_code == 304
