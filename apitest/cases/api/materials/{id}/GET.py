"""GET /api/materials/{id}."""

from route_cases import verify

verify("GET", "/api/materials/2147483647", "student", 404)
