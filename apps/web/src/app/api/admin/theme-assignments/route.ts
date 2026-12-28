import { proxyThemeRequest } from '@/lib/qke-theme-proxy';
export async function GET(request:Request) {
 const status=new URL(request.url).searchParams.get('status');
 return proxyThemeRequest(request,'/v1/admin/theme-assignments'+(status?'?status='+encodeURIComponent(status):''),'GET');
}
export async function POST(request:Request) {
 return proxyThemeRequest(request,'/v1/admin/theme-assignments','POST');
}
