"""GET /api/threads."""
from route_cases import verify

verify('GET', '/api/threads', 'student', 200, field='items')
