"""GET /api/observability."""
from route_cases import verify

verify('GET', '/api/observability', 'teacher', 200, field='series')
