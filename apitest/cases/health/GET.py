"""GET /health."""
from common import check, request
status, body, _ = request("GET","/health")
check("免认证健康检查",status==200 and "status" in body)
