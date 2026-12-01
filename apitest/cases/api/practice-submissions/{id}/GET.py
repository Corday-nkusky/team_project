"""GET /api/practice-submissions/{id}."""

from route_cases import verify

verify("GET", "/api/practice-submissions/2147483647", "student", 404)
