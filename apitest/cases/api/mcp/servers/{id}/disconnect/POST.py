"""POST /api/mcp/servers/{id}/disconnect."""
from route_cases import verify

verify('POST', '/api/mcp/servers/2147483647/disconnect', 'teacher', 404)
