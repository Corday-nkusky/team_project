"""POST /api/practice-submissions/{id}/hint."""

from route_cases import verify

verify("POST", "/api/practice-submissions/2147483647/hint", "student", 404)
