"""POST /api/threads/{id}/messages."""
from route_cases import verify

verify('POST', '/api/threads/2147483647/messages', 'student', 404, body={'client_message_id': 'no-thread', 'question': '查阅讲义'})
