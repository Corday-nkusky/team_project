"""DELETE /api/skills/{id}."""
from route_cases import verify

verify('DELETE', '/api/skills/2147483647', 'student', 403)
