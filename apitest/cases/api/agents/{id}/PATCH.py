"""PATCH /api/agents/{id}."""

from route_cases import verify

verify("PATCH", "/api/agents/2147483647", "student", 403, body={})
