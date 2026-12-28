import { proxyThemeRequest } from '@/lib/qke-theme-proxy';
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}) {
 const {id}=await params;
 return proxyThemeRequest(request,'/v1/admin/themes/'+encodeURIComponent(id)+'/relations','GET');
}
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}) {
 const {id}=await params;
 return proxyThemeRequest(request,'/v1/admin/themes/'+encodeURIComponent(id)+'/relations','POST');
}
