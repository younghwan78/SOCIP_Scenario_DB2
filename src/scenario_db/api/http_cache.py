"""HTTP validators for read-only JSON responses (O-05).

The response carries a strong ``ETag`` (digest of the serialised body) and
``Cache-Control: private, no-cache``: the browser revalidates every time, so a changed or deleted
row is never served from cache, and a matching ``If-None-Match`` gets ``304 Not Modified`` without
a body. The payload is still computed on every request; only the transfer is saved.
"""

from __future__ import annotations

import hashlib
import json
from typing import Any

from fastapi import Request, Response
from fastapi.encoders import jsonable_encoder

CACHE_CONTROL = "private, no-cache"


def _matches(request: Request, etag: str) -> bool:
    header = request.headers.get("if-none-match") or ""
    tags = {t.strip() for t in header.split(",") if t.strip()}
    return etag in tags or f"W/{etag}" in tags or "*" in tags


def _not_modified(etag: str) -> Response:
    return Response(status_code=304, headers={"ETag": etag, "Cache-Control": CACHE_CONTROL})


def json_response(request: Request, payload: Any) -> Response:
    """JSON with a content ETag; 304 when the client already holds it."""
    body = json.dumps(jsonable_encoder(payload), ensure_ascii=False, separators=(",", ":")).encode()
    etag = '"' + hashlib.sha256(body).hexdigest()[:32] + '"'
    if _matches(request, etag):
        return _not_modified(etag)
    return Response(content=body, media_type="application/json", headers={"ETag": etag, "Cache-Control": CACHE_CONTROL})
