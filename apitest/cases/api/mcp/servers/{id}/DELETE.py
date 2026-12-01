"""DELETE /api/mcp/servers/{id}."""
from route_cases import verify

verify('DELETE', '/api/mcp/servers/2147483647', 'student', 403)
