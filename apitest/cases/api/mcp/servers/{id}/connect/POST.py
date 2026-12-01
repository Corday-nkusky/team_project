"""POST /api/mcp/servers/{id}/connect."""
from route_cases import verify

verify('POST', '/api/mcp/servers/2147483647/connect', 'teacher', 404)
