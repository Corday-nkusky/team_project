"""POST /api/refresh."""
from common import check, request, STUDENT
_, session, _ = request("POST","/api/login",body={"username":STUDENT[0],"password":STUDENT[1]})
receipt={"refresh_token":session["refresh_token"]}
status, body, _=request("POST","/api/refresh",body=receipt)
check("轮转并拒绝重放 refresh",status==200 and body["refresh_token"]!=receipt["refresh_token"] and request("POST","/api/refresh",body=receipt)[0]==401)
