import { proxyThemeRequest } from '@/lib/qke-theme-proxy';
export async function GET(request:Request,{params}:{params:Promise<{id:string}>}) {
 const {id}=await params;
 return proxyThemeRequest(request,'/v1/admin/themes/'+encodeURIComponent(id),'GET');
}
export async function PATCH(request:Request,{params}:{params:Promise<{id:string}>}) {
 const {id}=await params;
 return proxyThemeRequest(request,'/v1/admin/themes/'+encodeURIComponent(id),'PATCH');
}
export async function DELETE(request:Request,{params}:{params:Promise<{id:string}>}) {
 const {id}=await params;
 return proxyThemeRequest(request,'/v1/admin/themes/'+encodeURIComponent(id),'DELETE');
}
