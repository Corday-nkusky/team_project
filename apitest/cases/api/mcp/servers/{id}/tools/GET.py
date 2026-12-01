"""GET /api/mcp/servers/{id}/tools."""
from route_cases import verify

verify('GET', '/api/mcp/servers/2147483647/tools', 'teacher', 404)
