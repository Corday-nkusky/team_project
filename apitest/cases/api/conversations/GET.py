"""GET /api/conversations."""
from route_cases import verify

verify('GET', '/api/conversations', 'student', 200, field='items')
