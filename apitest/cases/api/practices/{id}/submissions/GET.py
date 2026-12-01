"""GET /api/practices/{id}/submissions."""
from route_cases import verify

verify('GET', '/api/practices/2147483647/submissions', 'student', 404)
