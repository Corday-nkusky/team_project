"""GET /api/practices/{id}."""
from route_cases import verify

verify('GET', '/api/practices/2147483647', 'student', 404)
