"""GET /api/tasks/{task_id}."""
from route_cases import verify

verify('GET', '/api/tasks/00000000000000000000000000000000', 'student', 404)
