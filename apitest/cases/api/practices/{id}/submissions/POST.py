"""POST /api/practices/{id}/submissions."""
from route_cases import verify

verify('POST', '/api/practices/2147483647/submissions', 'student', 404, body={'answer': '本人作答'})
