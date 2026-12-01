"""POST /api/logout."""
from common import check, request, STUDENT
_, session, _ = request("POST","/api/login",body={"username":STUDENT[0],"password":STUDENT[1]})
receipt={"refresh_token":session["refresh_token"]}
status, body, _ = request("POST","/api/logout",body=receipt)
check("退出后旧 refresh 无法续期",status==200 and request("POST","/api/refresh",body=receipt)[0]==401)
