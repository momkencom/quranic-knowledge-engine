import { proxyThemeRequest } from '@/lib/qke-theme-proxy';
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}) {
 const {id}=await params;
 const limit=new URL(request.url).searchParams.get('limit');
 return proxyThemeRequest(request,'/v1/admin/themes/'+encodeURIComponent(id)+'/events'+(limit?'?limit='+encodeURIComponent(limit):''),'GET');
}
