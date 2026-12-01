"""GET /api/me/practice-submissions."""

from route_cases import verify

verify("GET", "/api/me/practice-submissions", "student", 200, field="items")
