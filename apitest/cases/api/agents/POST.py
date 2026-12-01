"""POST /api/agents."""

from route_cases import verify

verify("POST", "/api/agents", "student", 403, body={})
