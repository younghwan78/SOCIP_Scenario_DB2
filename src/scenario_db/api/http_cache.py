"""HTTP validators for read-only JSON responses (O-05).

The response carries a weak ``ETag`` (digest of the serialised JSON) and
``Cache-Control: private, no-cache``: the browser revalidates every time, so a changed or deleted
row is never served from cache, and a matching ``If-None-Match`` gets ``304 Not Modified`` without
a body. The payload is still computed on every request; only the transfer is saved.

The tag is weak because ``GZipMiddleware`` may compress the same JSON into a different byte
representation; ``Vary: Accept-Encoding`` is sent on the 304 as well, as on the 200 it stands for.
"""

from __future__ import annotations

import hashlib
import json
import re
from typing import Any

from fastapi import Request, Response
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel

CACHE_CONTROL = "private, no-cache"
_ENTITY_TAG = re.compile(r'(?:W/)?("[^"]*")')


def _matches(request: Request, etag: str) -> bool:
    """Weak comparison (RFC 9110 13.1.2) over every If-None-Match field line."""
    values = request.headers.getlist("if-none-match")
    if any(v.strip() == "*" for v in values):
        return True
    opaque = etag.removeprefix("W/")
    return any(m.group(1) == opaque for v in values for m in _ENTITY_TAG.finditer(v))


def _not_modified(etag: str) -> Response:
    return Response(
        status_code=304,
        headers={"ETag": etag, "Cache-Control": CACHE_CONTROL, "Vary": "Accept-Encoding"},
    )


def _body(payload: Any) -> bytes:
    if isinstance(payload, BaseModel):
        return payload.model_dump_json(by_alias=True).encode()  # as FastAPI's response_model default
    return json.dumps(jsonable_encoder(payload), ensure_ascii=False, separators=(",", ":")).encode()


def json_response(request: Request, payload: Any) -> Response:
    """JSON with a content ETag; 304 when the client already holds it."""
    body = _body(payload)
    etag = 'W/"' + hashlib.sha256(body).hexdigest()[:32] + '"'
    if _matches(request, etag):
        return _not_modified(etag)
    return Response(content=body, media_type="application/json", headers={"ETag": etag, "Cache-Control": CACHE_CONTROL})
