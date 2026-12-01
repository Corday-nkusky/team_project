"""GET /api/practices."""
from route_cases import verify

verify('GET', '/api/practices', 'student', 200, field='items')
