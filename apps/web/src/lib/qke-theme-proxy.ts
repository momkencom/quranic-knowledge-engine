import { randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE, verifySameOriginMutation } from '@/lib/qke-session-cookie';

const API=process.env.QKE_API_INTERNAL_URL??'http://127.0.0.1:3000';

export async function proxyThemeRequest(request:Request,path:string,method:'GET'|'POST'|'PATCH'|'DELETE') {
  if(method!=='GET'&&!verifySameOriginMutation(request)) return NextResponse.json({error:'Cross-origin request denied.'},{status:403});
  const token=(await cookies()).get(SESSION_COOKIE)?.value;
  if(!token) return NextResponse.json({error:'Authentication required.'},{status:401});
  const requestId=request.headers.get('x-request-id')??randomUUID();
  const headers:Record<string,string>={Authorization:'Bearer '+token,'X-Request-Id':requestId};
  let body:string|undefined;
  if(method==='POST'||method==='PATCH') { headers['Content-Type']='application/json'; body=await request.text(); }
  try {
    const upstream=await fetch(API+path,{method,headers,body,cache:'no-store'});
    const payload=await upstream.json().catch(()=>({}));
    return NextResponse.json(payload,{status:upstream.status,headers:{
      'Cache-Control':'no-store','X-Request-Id':upstream.headers.get('x-request-id')??requestId
    }});
  } catch {
    return NextResponse.json({error:'Themes service unavailable.'},{status:502,headers:{'X-Request-Id':requestId}});
  }
}
