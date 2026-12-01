// Browser regression for the new pages. Only the selected fixture request is replaced.
export async function workspaceStates({ evaluate, send, base, ok }) {
  await send('Page.navigate', { url: base + '/' })
  await evaluate(`(async () => {
    const res=await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'teacher1',password:'teacher123'})})
    const x=await res.json(); localStorage.setItem('cc_user',JSON.stringify(x.user));localStorage.setItem('cc_access',x.access_token);localStorage.setItem('cc_refresh',x.refresh_token)
  })()`)
  await send('Page.navigate',{url:base+'/?acceptance=views#home'})
  await evaluate(`(async()=>{
    const until=async fn=>{const end=Date.now()+7000;while(Date.now()<end){const v=fn();if(v)return v;await new Promise(r=>setTimeout(r,60))}return false}
    await until(()=>document.querySelector('.home-cards'))
    const real=window.fetch.bind(window)
    const fixture={mode:'real',path:'',release:null,until,nav:name=>[...document.querySelectorAll('.main-nav button')].find(e=>e.textContent.trim()===name)?.click()}
    window.__courseViews=fixture
    window.fetch=async(input,init)=>{
      const path=new URL(typeof input==='string'?input:input.url,location.href).pathname
      if(path!==fixture.path||fixture.mode==='real')return real(input,init)
      if(fixture.mode==='hold')await new Promise(r=>{fixture.release=r})
      const err=fixture.mode==='error'
      return new Response(JSON.stringify(err?{error:{code:'unavailable',message:'验收临时不可用'}}:{items:[]}),{status:err?503:200,headers:{'Content-Type':'application/json'}})
    }
  })()`)
  const pages = [
    ['助手配置','/api/agents','正在读取配置','还没有助手'],
    ['助手会话','/api/agents','正在读取会话','暂无已启用助手'],
    ['班级作业','/api/practices','正在读取本班作业','教师发布作业后会出现在这里'],
    ['操作审计','/api/audit','正在读取审计记录','该条件下暂无操作记录'],
  ]
  for (const [name,path,loading,empty] of pages) {
    const result=await evaluate(`(async(args)=>{
      const [name,path,loading,empty]=args, s=window.__courseViews, main=()=>document.querySelector('.page-content')?.innerText||''
      s.path='';s.nav('提问问答'); await s.until(()=>document.querySelector('nav [aria-current=page]')?.textContent.trim()==='提问问答')
      s.path=path;s.mode='hold';s.release=null;s.nav(name)
      const pending=await s.until(()=>s.release&&main().includes(loading))
      if(!s.release)return [false,false,false,false]
      s.mode='error';s.release();const failed=await s.until(()=>!!document.querySelector('.page-content [role=alert]'))
      s.mode='empty'
      const retry=[...document.querySelectorAll('.page-content button')].find(b=>b.textContent.trim()==='重新读取')
      if(retry)retry.click()
      const vacant=await s.until(()=>main().includes(empty))
      s.mode='real';s.nav('提问问答');await s.until(()=>document.querySelector('nav [aria-current=page]')?.textContent.trim()==='提问问答');s.nav(name)
      const ready=await s.until(()=>document.querySelector('nav [aria-current=page]')?.textContent.trim()===name&&!main().includes(loading)&&!document.querySelector('.page-content [role=alert]'))
      return [!!pending,!!failed,!!vacant,!!ready]
    })(${JSON.stringify([name,path,loading,empty])})`)
    ok(name+' · 加载、失败、重试空态、恢复真实数据',result?.every(Boolean),JSON.stringify(result))
  }
}
