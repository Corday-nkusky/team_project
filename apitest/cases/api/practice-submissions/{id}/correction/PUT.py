"""PUT /api/practice-submissions/{id}/correction."""

from route_cases import verify

verify(
    "PUT",
    "/api/practice-submissions/2147483647/correction",
    "student",
    404,
    body={"correction": "本人订正"},
)
