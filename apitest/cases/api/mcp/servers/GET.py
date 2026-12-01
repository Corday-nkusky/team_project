"""GET /api/mcp/servers."""
from route_cases import verify

verify('GET', '/api/mcp/servers', 'teacher', 200, field='items')
