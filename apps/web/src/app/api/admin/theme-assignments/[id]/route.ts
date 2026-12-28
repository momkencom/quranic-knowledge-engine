import { proxyThemeRequest } from '@/lib/qke-theme-proxy';
export async function PATCH(request:Request,{params}:{params:Promise<{id:string}>}) {
 const {id}=await params;
 return proxyThemeRequest(request,'/v1/admin/theme-assignments/'+encodeURIComponent(id),'PATCH');
}
