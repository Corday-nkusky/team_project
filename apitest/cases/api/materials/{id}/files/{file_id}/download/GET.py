"""GET /api/materials/{id}/files/{file_id}/download."""

from route_cases import verify

verify("GET", "/api/materials/2147483647/files/2147483647/download", "student", 404)
