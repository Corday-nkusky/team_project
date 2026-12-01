"""GET /api/materials."""

from route_cases import verify

verify("GET", "/api/materials", "student", 200, field="materials")
