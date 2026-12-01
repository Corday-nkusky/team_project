"""POST /api/threads."""
from route_cases import verify

verify('POST', '/api/threads', 'student', 400, body={'agent_id': 0})
