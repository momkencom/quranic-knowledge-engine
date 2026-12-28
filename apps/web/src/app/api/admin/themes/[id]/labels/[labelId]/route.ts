import { proxyThemeRequest } from '@/lib/qke-theme-proxy';
export async function PATCH(request:Request,{params}:{params:Promise<{id:string;labelId:string}>}) {
 const {id,labelId}=await params;
 return proxyThemeRequest(request,'/v1/admin/themes/'+encodeURIComponent(id)+'/labels/'+encodeURIComponent(labelId),'PATCH');
}
export async function DELETE(request:Request,{params}:{params:Promise<{id:string;labelId:string}>}) {
 const {id,labelId}=await params;
 return proxyThemeRequest(request,'/v1/admin/themes/'+encodeURIComponent(id)+'/labels/'+encodeURIComponent(labelId),'DELETE');
}
