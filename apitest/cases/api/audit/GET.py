"""GET /api/audit."""
from route_cases import verify

verify('GET', '/api/audit', 'teacher', 200, field='items')
