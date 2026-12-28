import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE } from '@/lib/qke-session-cookie';
const API = process.env.QKE_API_INTERNAL_URL ?? 'http://127.0.0.1:3000';
export async function GET(request: Request) {
  const token=(await cookies()).get(SESSION_COOKIE)?.value;
  if(!token) return NextResponse.json({error:'Authentication required.'},{status:401});
  const url=new URL('/v1/admin/themes/source-references',API);
  const search=new URL(request.url).searchParams.get('search');
  if(search) url.searchParams.set('search',search);
  try { const upstream=await fetch(url,{headers:{Authorization:'Bearer '+token},cache:'no-store'}); const payload=await upstream.json().catch(()=>({})); return NextResponse.json(payload,{status:upstream.status,headers:{'Cache-Control':'no-store'}}); }
  catch { return NextResponse.json({error:'Source registry unavailable.'},{status:502}); }
}
