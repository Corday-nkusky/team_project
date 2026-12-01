"""POST /api/materials/{id}/reindex."""

from route_cases import verify

verify("POST", "/api/materials/2147483647/reindex", "teacher", 404)
