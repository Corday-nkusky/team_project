"""GET /api/practice-jobs/{task_id}."""

from route_cases import verify

verify("GET", "/api/practice-jobs/00000000000000000000000000000000", "student", 404)
