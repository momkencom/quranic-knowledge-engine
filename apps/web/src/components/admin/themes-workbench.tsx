'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { RefreshCw, Plus, Send, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { StatusAlert } from '@/components/shared';

type Theme = {
  id: string; parent_id: string | null; slug: string; node_kind: string;
  definition: string | null; scope_note: string | null; sort_order: number;
  status: string; labels: Array<{ id: string; locale: string; label: string; labelType: string }>;
};

export function ThemesWorkbench({ locale }: { locale: string }) {
  const ar = locale === 'ar';
  const t = (en: string, aa: string) => ar ? aa : en;
  const [themes,setThemes] = useState<Theme[]>([]);
  const [status,setStatus] = useState('all');
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [success,setSuccess] = useState('');
  const [slug,setSlug] = useState('');
  const [label,setLabel] = useState('');
  const [kind,setKind] = useState('theme');
  const [parentId,setParentId] = useState('root');
  const [definition,setDefinition] = useState('');
  const [scopeNote,setScopeNote] = useState('');

  async function refresh() {
    setLoading(true); setError('');
    try {
      const query = status === 'all' ? '' : '?status=' + encodeURIComponent(status);
      const response = await fetch('/api/admin/themes' + query,{cache:'no-store'});
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || t('Could not load themes.','تعذر تحميل الموضوعات.'));
      setThemes(data.themes || []);
    } catch (e) { setError(e instanceof Error ? e.message : t('Request failed.','فشل الطلب.')); }
    finally { setLoading(false); }
  }
  useEffect(() => { void refresh(); }, [status]);

  async function create(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setSuccess('');
    try {
      const response = await fetch('/api/admin/themes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        slug, nodeKind:kind, parentId:parentId === 'root' ? null : parentId, definition:definition || null,
        scopeNote:scopeNote || null, labels:[{locale:'ar',label,labelType:'preferred'}]
      })});
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || data.error || t('Could not create theme.','تعذر إنشاء الموضوع.'));
      setSlug(''); setLabel(''); setDefinition(''); setScopeNote('');
      setSuccess(t('Draft theme created.','تم إنشاء مسودة الموضوع.'));
      await refresh();
    } catch(e) { setError(e instanceof Error ? e.message : t('Request failed.','فشل الطلب.')); }
    finally { setBusy(false); }
  }

  async function action(id: string, name: 'submit'|'approve') {
    setBusy(true); setError(''); setSuccess('');
    try {
      const response = await fetch('/api/admin/themes/' + encodeURIComponent(id) + '/' + name,{method:'POST'});
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || data.error || t('Action failed.','تعذر تنفيذ الإجراء.'));
      setSuccess(name === 'submit' ? t('Submitted for independent review.','أُرسل للمراجعة المستقلة.') : t('Theme published.','تم نشر الموضوع.'));
      await refresh();
    } catch(e) { setError(e instanceof Error ? e.message : t('Request failed.','فشل الطلب.')); }
    finally { setBusy(false); }
  }

  async function saveDraft(theme: Theme) {
    const nextDefinition = window.prompt(t('Edit definition', 'تعديل التعريف'), theme.definition || '');
    if (nextDefinition === null) return;
    setBusy(true); setError(''); setSuccess('');
    try {
      const response = await fetch('/api/admin/themes/' + encodeURIComponent(theme.id),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({definition:nextDefinition})});
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || data.error || t('Could not update theme.','تعذر تحديث الموضوع.'));
      setSuccess(t('Draft updated.','تم تحديث المسودة.'));
      await refresh();
    } catch(e) { setError(e instanceof Error ? e.message : t('Request failed.','فشل الطلب.')); }
    finally { setBusy(false); }
  }

  const labelOf = (theme: Theme) => theme.labels?.find(x => x.locale === 'ar' && x.labelType === 'preferred')?.label || theme.slug;
  const statusLabel = (value: string) => ({draft:t('Draft','مسودة'),under_review:t('Under review','قيد المراجعة'),published:t('Published','منشور'),retired:t('Retired','متقاعد')} as Record<string,string>)[value] || value;

  return <div className="container-shell space-y-6 py-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-semibold">{t('Quranic themes','الموضوعات القرآنية')}</h1>
      <p className="text-sm text-muted-foreground">{t('Midad-authored taxonomy and evidence-backed editorial workflow.','تصنيف أصيل لمِداد وسير عمل تحريري قائم على الأدلة.')}</p></div>
      <div className="flex gap-2">
        <Select value={status} onValueChange={setStatus}><SelectTrigger className="w-40"><SelectValue /></SelectTrigger><SelectContent>
          <SelectItem value="all">{t('All statuses','كل الحالات')}</SelectItem><SelectItem value="draft">{t('Draft','مسودة')}</SelectItem><SelectItem value="under_review">{t('Under review','قيد المراجعة')}</SelectItem><SelectItem value="published">{t('Published','منشور')}</SelectItem><SelectItem value="retired">{t('Retired','متقاعد')}</SelectItem>
        </SelectContent></Select>
        <Button variant="outline" onClick={() => void refresh()} disabled={loading}><RefreshCw className="mr-2 size-4"/>{t('Refresh','تحديث')}</Button>
      </div>
    </div>
    {error && <StatusAlert tone="error" title={error}/>}
    {success && <StatusAlert tone="success" title={success}/>}
    <Card><CardHeader><CardTitle>{t('Create a theme node','إنشاء عقدة موضوعية')}</CardTitle><CardDescription>{t('Add original taxonomy content. A preferred Arabic label is required for review.','أضف محتوى تصنيفيًا أصيلًا. يلزم اسم عربي معتمد قبل الإرسال للمراجعة.')}</CardDescription></CardHeader>
      <CardContent><form onSubmit={create} className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2"><label className="text-sm font-medium">{t('Slug','المعرّف')}</label><Input required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" value={slug} onChange={e=>setSlug(e.target.value)} placeholder="faith-and-belief"/></div>
        <div className="space-y-2"><label className="text-sm font-medium">{t('Arabic label','التسمية العربية')}</label><Input required value={label} onChange={e=>setLabel(e.target.value)} placeholder="الإيمان والعقيدة"/></div>
        <div className="space-y-2"><label className="text-sm font-medium">{t('Node kind','نوع العقدة')}</label><Select value={kind} onValueChange={setKind}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{['domain','category','theme','concept','other'].map(x=><SelectItem key={x} value={x}>{x}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-2"><label className="text-sm font-medium">{t('Parent node','العقدة الأم')}</label><Select value={parentId} onValueChange={setParentId}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="root">{t('Root','جذر')}</SelectItem>{themes.filter(x=>x.status!=='retired').map(x=><SelectItem key={x.id} value={x.id}>{labelOf(x)} · {x.status}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-2 md:col-span-2"><label className="text-sm font-medium">{t('Definition','التعريف')}</label><Textarea value={definition} onChange={e=>setDefinition(e.target.value)} rows={2}/></div>
        <div className="space-y-2 md:col-span-2"><label className="text-sm font-medium">{t('Scope note','حدود الموضوع')}</label><Textarea value={scopeNote} onChange={e=>setScopeNote(e.target.value)} rows={2}/></div>
        <div className="md:col-span-2"><Button type="submit" disabled={busy}><Plus className="mr-2 size-4"/>{t('Create draft','إنشاء مسودة')}</Button></div>
      </form></CardContent>
    </Card>
    <Card><CardHeader><CardTitle>{t('Theme taxonomy','شجرة الموضوعات')}</CardTitle><CardDescription>{t('Up to 500 nodes. Publishing requires the reviewer permission; only published nodes are exposed publicly.','حتى 500 عقدة. النشر يتطلب صلاحية المراجع، ولا تظهر للعامة إلا العقد المنشورة.')}</CardDescription></CardHeader>
      <CardContent>{loading ? <p className="py-8 text-center text-muted-foreground">{t('Loading…','جارٍ التحميل…')}</p> : themes.length === 0 ? <p className="py-8 text-center text-muted-foreground">{t('No themes in this view.','لا توجد موضوعات في هذا العرض.')}</p> :
        <div className="space-y-3">{themes.map(theme=><div key={theme.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
          <div className="min-w-0 space-y-1"><div className="flex flex-wrap items-center gap-2"><span className="font-medium">{labelOf(theme)}</span><Badge variant="outline">{statusLabel(theme.status)}</Badge><Badge variant="secondary">{theme.node_kind}</Badge></div><p className="text-xs text-muted-foreground" dir="ltr">{theme.slug} · {theme.id}</p>{theme.definition && <p className="text-sm text-muted-foreground">{theme.definition}</p>}</div>
          <div className="flex flex-wrap gap-2">
            {theme.status === 'draft' && <><Button size="sm" variant="outline" disabled={busy} onClick={()=>void saveDraft(theme)}>{t('Edit definition','تعديل التعريف')}</Button><Button size="sm" disabled={busy} onClick={()=>void action(theme.id,'submit')}><Send className="mr-1 size-3"/>{t('Submit','إرسال')}</Button></>}
            {theme.status === 'under_review' && <Button size="sm" disabled={busy} onClick={()=>void action(theme.id,'approve')}><CheckCircle2 className="mr-1 size-3"/>{t('Approve & publish','اعتماد ونشر')}</Button>}
          </div>
        </div>)}</div>}
      </CardContent>
    </Card>
  </div>;
}
