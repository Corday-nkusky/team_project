"""GET /api/threads/{id}/messages."""
from route_cases import verify

verify('GET', '/api/threads/2147483647/messages', 'student', 404)
