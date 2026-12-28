import { proxyThemeRequest } from '@/lib/qke-theme-proxy';
export async function GET(request:Request) {
 const search=new URL(request.url).searchParams.get('search');
 return proxyThemeRequest(request,'/v1/admin/themes/source-references'+(search?'?search='+encodeURIComponent(search):''),'GET');
}
