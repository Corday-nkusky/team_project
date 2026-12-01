"""PUT /api/practice-submissions/{id}/score."""

from route_cases import verify

verify("PUT", "/api/practice-submissions/2147483647/score", "student", 403, body={})
