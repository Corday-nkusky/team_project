"""POST /api/materials."""

from route_cases import verify

verify("POST", "/api/materials", "student", 403, body={})
