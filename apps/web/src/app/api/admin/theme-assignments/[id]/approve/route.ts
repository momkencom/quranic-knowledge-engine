import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE, verifySameOriginMutation } from '@/lib/qke-session-cookie';
const API = process.env.QKE_API_INTERNAL_URL ?? 'http://127.0.0.1:3000';
export async function POST(request: Request, { params }: { params: Promise<{id:string}> }) {
  if(!verifySameOriginMutation(request)) return NextResponse.json({error:'Cross-origin request denied.'},{status:403});
  const token=(await cookies()).get(SESSION_COOKIE)?.value;
  if(!token) return NextResponse.json({error:'Authentication required.'},{status:401});
  const {id}=await params;
  try { const upstream=await fetch(API+'/v1/admin/theme-assignments/'+encodeURIComponent(id)+'/approve',{method:'POST',headers:{Authorization:'Bearer '+token,...('approve'==='reject'?{'Content-Type':'application/json'}:{})},body:'approve'==='reject'?await request.text():undefined,cache:'no-store'}); const payload=await upstream.json().catch(()=>({})); return NextResponse.json(payload,{status:upstream.status,headers:{'Cache-Control':'no-store'}}); }
  catch { return NextResponse.json({error:'Themes service unavailable.'},{status:502}); }
}
