"""GET /api/agents."""

from route_cases import verify

verify("GET", "/api/agents", "student", 200, field="items")
