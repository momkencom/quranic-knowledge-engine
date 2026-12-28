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

type Assignment = { id:string; theme_id:string; surah_number:number; ayah_number:number; evidence_note:string; review_status:string; theme_label:string; supporting_sources:number; span_start_word:number|null; span_end_word:number|null; assertion_kind:string; annotation_method:string; confidence:number|null; sources:Array<{sourceReferenceId:string;supportType:string;note:string|null}> };
type ThemeRelation = {id:string;subject_theme_id:string;object_theme_id:string;relation_type:string;evidence_note:string;claim_id:string;review_status:string;source_count:number;sources:Array<{sourceReferenceId:string;supportType:string;note:string|null}>};
type ThemeEvent = {id:string;event_type:string;actor_ref:string|null;request_id:string|null;created_at:string;before_state:unknown;after_state:unknown};
type SourceRef = { id:string; title:string; author_or_organization:string|null; locator:string|null; page:string|null; quotation:string|null };
type Theme = {
  id: string; parent_id: string | null; slug: string; node_kind: string;
  definition: string | null; scope_note: string | null; sort_order: number;
  status: string; labels: Array<{ id: string; locale: string; label: string; labelType: string }>;
};

export function ThemesWorkbench({ locale }: { locale: string }) {
  const ar = locale === 'ar';
  const t = (en: string, aa: string) => ar ? aa : en;
  const [themes,setThemes] = useState<Theme[]>([]);
  const [assignments,setAssignments] = useState<Assignment[]>([]);
  const [relations,setRelations] = useState<ThemeRelation[]>([]);
  const [events,setEvents] = useState<ThemeEvent[]>([]);
  const [sources,setSources] = useState<SourceRef[]>([]);
  const [selectedTheme,setSelectedTheme] = useState('');
  const [surah,setSurah] = useState('1');
  const [ayah,setAyah] = useState('1');
  const [evidence,setEvidence] = useState('');
  const [sourceId,setSourceId] = useState('');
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
  const [relationTarget,setRelationTarget] = useState('');
  const [editingRelationId,setEditingRelationId] = useState<string|null>(null);
  const [editingRelationSources,setEditingRelationSources] = useState<Array<{sourceReferenceId:string;supportType:string;note:string|null}>>([]);
  const [relationType,setRelationType] = useState('related_to');
  const [relationEvidence,setRelationEvidence] = useState('');

  async function refresh() {
    setLoading(true); setError('');
    try {
      const query = status === 'all' ? '' : '?status=' + encodeURIComponent(status);
      const [response, queueResponse, sourceResponse] = await Promise.all([
        fetch('/api/admin/themes' + query, { cache: 'no-store' }),
        fetch('/api/admin/theme-assignments', { cache: 'no-store' }),
        fetch('/api/admin/themes/source-references', { cache: 'no-store' })
      ]);
      const [data, queueData, sourceData] = await Promise.all([
        response.json(),
        queueResponse.json(),
        sourceResponse.json()
      ]);
      if (!response.ok) throw new Error(data.error || t('Could not load themes.','تعذر تحميل الموضوعات.'));
      setThemes(data.themes || []);
      if (!queueResponse.ok) throw new Error(queueData.error || t('Could not load annotation queue.','تعذر تحميل قائمة الإسنادات.'));
      if (!sourceResponse.ok) throw new Error(sourceData.error || t('Could not load evidence sources.','تعذر تحميل المراجع.'));
      setAssignments((queueData.assignments || []).filter((x:Assignment)=>x.review_status==='draft' || x.review_status==='under_review' || x.review_status==='rejected' || x.review_status==='approved'));
      setSources(sourceData.sourceReferences || []);
      if (!selectedTheme && (data.themes || []).length) setSelectedTheme(data.themes.find((x:Theme)=>x.status==='published')?.id || data.themes[0].id);
      else if (selectedTheme) await refreshRelations(selectedTheme);
    } catch (e) { setError(e instanceof Error ? e.message : t('Request failed.','فشل الطلب.')); }
    finally { setLoading(false); }
  }
  async function refreshAudit(themeId=selectedTheme) {
    if(!themeId) { setEvents([]); return; }
    try { const response=await fetch('/api/admin/themes/'+encodeURIComponent(themeId)+'/events?limit=50',{cache:'no-store'}); const data=await response.json(); if(response.ok) setEvents(data.events||[]); }
    catch { /* Audit history remains available through the API and MCP if this panel fails. */ }
  }

  async function refreshRelations(themeId=selectedTheme) {
    if(!themeId) { setRelations([]); return; }
    try {
      const response=await fetch('/api/admin/themes/'+encodeURIComponent(themeId)+'/relations',{cache:'no-store'});
      const data=await response.json();
      if(response.ok) setRelations(data.relations||[]);
      await refreshAudit(themeId);
    } catch { /* Keep the primary workbench usable if the optional relation list is unavailable. */ }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(()=>{ if(selectedTheme) void refreshRelations(selectedTheme); },[selectedTheme]);


  async function addLabel(theme:Theme) {
    const locale=window.prompt(t('Label locale (ar, en, ...)','لغة التسمية (ar, en, ...)'),'ar')?.trim().toLowerCase()||'';
    if(!locale) return;
    const label=window.prompt(t('New localized label','التسمية الجديدة'))?.trim()||'';
    if(!label) return;
    const labelType=window.prompt(t('Label type: preferred, alternate, transliteration, keyword','نوع التسمية: preferred أو alternate أو transliteration أو keyword'),'alternate')?.trim()||'alternate';
    setBusy(true);setError('');setSuccess('');
    try { const response=await fetch('/api/admin/themes/'+encodeURIComponent(theme.id)+'/labels',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({locale,label,labelType})}); const data=await response.json(); if(!response.ok) throw new Error(data.message||data.error||t('Could not add label.','تعذر إضافة التسمية.')); setSuccess(t('Label added.','تمت إضافة التسمية.')); await refresh(); }
    catch(e){setError(e instanceof Error?e.message:t('Request failed.','فشل الطلب.'));} finally{setBusy(false);}
  }

  async function editLabel(theme:Theme,item:Theme['labels'][number]) {
    const next=window.prompt(t('Edit localized label','تعديل التسمية'),item.label);
    if(next===null||!next.trim()) return;
    setBusy(true);setError('');setSuccess('');
    try { const response=await fetch('/api/admin/themes/'+encodeURIComponent(theme.id)+'/labels/'+encodeURIComponent(item.id),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({locale:item.locale,label:next.trim(),labelType:item.labelType})}); const data=await response.json(); if(!response.ok) throw new Error(data.message||data.error||t('Could not update label.','تعذر تحديث التسمية.')); setSuccess(t('Label updated.','تم تحديث التسمية.')); await refresh(); }
    catch(e){setError(e instanceof Error?e.message:t('Request failed.','فشل الطلب.'));} finally{setBusy(false);}
  }
  async function removeLabel(theme:Theme,item:Theme['labels'][number]) {
    if(!window.confirm(t('Delete this label?','حذف هذه التسمية؟'))) return;
    setBusy(true);setError('');setSuccess('');
    try { const response=await fetch('/api/admin/themes/'+encodeURIComponent(theme.id)+'/labels/'+encodeURIComponent(item.id),{method:'DELETE'}); const data=await response.json(); if(!response.ok) throw new Error(data.message||data.error||t('Could not delete label.','تعذر حذف التسمية.')); setSuccess(t('Label deleted.','تم حذف التسمية.')); await refresh(); }
    catch(e){setError(e instanceof Error?e.message:t('Request failed.','فشل الطلب.'));} finally{setBusy(false);}
  }
  async function createRelation(event:FormEvent) {
    event.preventDefault(); if(!selectedTheme||!relationTarget||(!sourceId&&!editingRelationId)) return;
    setBusy(true);setError('');setSuccess('');
    try { const url=editingRelationId?'/api/admin/theme-relations/'+encodeURIComponent(editingRelationId):'/api/admin/themes/'+encodeURIComponent(selectedTheme)+'/relations'; const relationSources=editingRelationId?[...editingRelationSources]:[]; if(sourceId&&!relationSources.some(x=>x.sourceReferenceId===sourceId)) relationSources.push({sourceReferenceId:sourceId,supportType:'supports',note:null}); const response=await fetch(url,{method:editingRelationId?'PATCH':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({objectThemeId:relationTarget,relationType,evidenceNote:relationEvidence,sources:relationSources})}); const data=await response.json(); if(!response.ok) throw new Error(data.message||data.error||t('Could not save relation.','تعذر حفظ العلاقة.')); setEditingRelationId(null);setEditingRelationSources([]);setRelationEvidence('');setSuccess(editingRelationId?t('Relation updated.','تم تحديث العلاقة.'):t('Draft relation created.','تم إنشاء مسودة العلاقة.')); await refreshRelations(); }
    catch(e){setError(e instanceof Error?e.message:t('Request failed.','فشل الطلب.'));} finally{setBusy(false);}
  }
  function editRelation(item:ThemeRelation) {
    setEditingRelationId(item.id);
    setEditingRelationSources(item.sources||[]);
    setRelationTarget(item.object_theme_id);
    setRelationType(item.relation_type);
    setRelationEvidence(item.evidence_note);
  }


  async function relationAction(item:ThemeRelation, actionName:'submit'|'approve'|'reject') {
    setBusy(true);setError('');setSuccess('');
    try {
      let body:string|undefined;
      if(actionName==='reject'){
        const rationale=window.prompt(t('Rejection rationale','مبرر الرفض'))?.trim()||'';
        if(!rationale) return;
        body=JSON.stringify({rationale});
      }
      const response=await fetch('/api/admin/theme-relations/'+encodeURIComponent(item.id)+'/'+actionName,{
        method:'POST',headers:body?{'Content-Type':'application/json'}:undefined,body
      });
      const data=await response.json();
      if(!response.ok) throw new Error(data.message||data.error||t('Relation review action failed.','تعذر تنفيذ قرار مراجعة العلاقة.'));
      setSuccess(t('Relation workflow updated.','تم تحديث حالة العلاقة.'));
      await refreshRelations();
    } catch(e){setError(e instanceof Error?e.message:t('Request failed.','فشل الطلب.'));}
    finally{setBusy(false);}
  }

  async function supersedeRelation(id:string) {
    const rationale=window.prompt(t('Why should this relation be superseded?','ما سبب إيقاف هذه العلاقة؟'))?.trim()||''; if(!rationale) return;
    setBusy(true);setError('');setSuccess('');
    try { const response=await fetch('/api/admin/theme-relations/'+encodeURIComponent(id)+'/supersede',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({rationale})}); const data=await response.json(); if(!response.ok) throw new Error(data.message||data.error||t('Could not supersede relation.','تعذر إيقاف العلاقة.')); setSuccess(t('Relation superseded.','تم إيقاف العلاقة.')); await refreshRelations(); }
    catch(e){setError(e instanceof Error?e.message:t('Request failed.','فشل الطلب.'));} finally{setBusy(false);}
  }

  // Refresh when the selected taxonomy status filter changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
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

  async function createAssignment(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(''); setSuccess('');
    try {
      const payload = { themeId:selectedTheme, surahNumber:Number(surah), ayahNumber:Number(ayah), assertionKind:'explicit',
        evidenceNote:evidence, annotationMethod:'human', sources:sourceId ? [{sourceReferenceId:sourceId,supportType:'supports'}] : [] };
      const response = await fetch('/api/admin/theme-assignments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || data.error || t('Could not create annotation.','تعذر إنشاء الإسناد.'));
      setEvidence(''); setSuccess(t('Annotation draft created.','تم إنشاء مسودة الإسناد.'));
      await refresh();
    } catch(e) { setError(e instanceof Error ? e.message : t('Request failed.','فشل الطلب.')); }
    finally { setBusy(false); }
  }

  async function updateAssignment(item:Assignment) {
    const next=window.prompt(t('Edit evidence note','تعديل وجه الاستدلال'),item.evidence_note);
    if(next===null||!next.trim()) return;
    setBusy(true);setError('');setSuccess('');
    try { const response=await fetch('/api/admin/theme-assignments/'+encodeURIComponent(item.id),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({themeId:item.theme_id,surahNumber:item.surah_number,ayahNumber:item.ayah_number,spanStartWord:item.span_start_word,spanEndWord:item.span_end_word,assertionKind:item.assertion_kind,evidenceNote:next.trim(),annotationMethod:item.annotation_method,confidence:item.confidence,sources:item.sources})}); const data=await response.json(); if(!response.ok) throw new Error(data.message||data.error||t('Could not update annotation.','تعذر تحديث الإسناد.')); setSuccess(t('Annotation updated.','تم تحديث الإسناد.')); await refresh(); }
    catch(e){setError(e instanceof Error?e.message:t('Request failed.','فشل الطلب.'));} finally{setBusy(false);}
  }
  async function assignmentAction(id:string, actionName:'submit'|'approve'|'reject'|'supersede') {
    setBusy(true); setError(''); setSuccess('');
    try {
      let body: string | undefined;
      if (actionName === 'reject' || actionName === 'supersede') {
        const rationale = window.prompt(actionName==='supersede'?t('Supersede rationale','مبرر الاستبدال'):t('Rejection rationale','مبرر الرفض'))?.trim() || '';
        if (!rationale) return;
        body = JSON.stringify({rationale});
      }
      const routeAction = actionName === 'supersede' ? 'supersede' : actionName;
      const response = await fetch('/api/admin/theme-assignments/'+encodeURIComponent(id)+'/'+routeAction,{method:'POST',headers:body ? {'Content-Type':'application/json'} : undefined,body});
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || data.error || t('Review action failed.','تعذر تنفيذ قرار المراجعة.'));
      setSuccess(t('Annotation workflow updated.','تم تحديث حالة الإسناد.'));
      await refresh();
    } catch(e) { setError(e instanceof Error ? e.message : t('Request failed.','فشل الطلب.')); }
    finally { setBusy(false); }
  }


  async function retireTheme(id:string) {
    if(!window.confirm(t('Retire this theme? Public access will stop.','إيقاف هذا الموضوع؟ سيتوقف ظهوره للعامة.'))) return;
    setBusy(true);setError('');setSuccess('');
    try { const response=await fetch('/api/admin/themes/'+encodeURIComponent(id),{method:'DELETE'}); const data=await response.json(); if(!response.ok) throw new Error(data.message||data.error||t('Could not retire theme.','تعذر إيقاف الموضوع.')); setSuccess(t('Theme retired.','تم إيقاف الموضوع.')); await refresh(); }
    catch(e){setError(e instanceof Error?e.message:t('Request failed.','فشل الطلب.'));} finally{setBusy(false);}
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
    <Card><CardHeader><CardTitle>{t('Create an ayah annotation','إسناد موضوع إلى آية')}</CardTitle><CardDescription>{t('Create an evidence-backed theme assignment. Source citation is required before approval.','أنشئ إسنادًا موضوعيًا موثقًا. يلزم الاستشهاد بمرجع قبل الاعتماد.')}</CardDescription></CardHeader>
      <CardContent><form onSubmit={createAssignment} className="grid gap-3 md:grid-cols-2">
        <div className="space-y-2"><label className="text-sm font-medium">{t('Published theme','الموضوع المنشور')}</label><Select value={selectedTheme} onValueChange={setSelectedTheme}><SelectTrigger><SelectValue placeholder={t('Choose a theme','اختر موضوعًا')}/></SelectTrigger><SelectContent>{themes.filter(x=>x.status==='published').map(x=><SelectItem key={x.id} value={x.id}>{labelOf(x)}</SelectItem>)}</SelectContent></Select></div>
        <div className="grid grid-cols-2 gap-2"><div className="space-y-2"><label className="text-sm font-medium">{t('Surah','السورة')}</label><Input type="number" min="1" max="114" value={surah} onChange={e=>setSurah(e.target.value)} required/></div><div className="space-y-2"><label className="text-sm font-medium">{t('Ayah','الآية')}</label><Input type="number" min="1" max="286" value={ayah} onChange={e=>setAyah(e.target.value)} required/></div></div>
        <div className="space-y-2 md:col-span-2"><label className="text-sm font-medium">{t('Evidence note','وجه الاستدلال')}</label><Textarea value={evidence} onChange={e=>setEvidence(e.target.value)} required minLength={5} rows={3}/></div>
        <div className="space-y-2 md:col-span-2"><label className="text-sm font-medium">{t('Supporting source (optional at draft stage)','المرجع الداعم (اختياري في المسودة)')}</label><Select value={sourceId} onValueChange={setSourceId}><SelectTrigger><SelectValue placeholder={t('Select a source reference','اختر مرجعًا')}/></SelectTrigger><SelectContent>{sources.map(x=><SelectItem key={x.id} value={x.id}>{x.title}{x.page ? ' · '+x.page : ''}{x.locator ? ' · '+x.locator : ''}</SelectItem>)}</SelectContent></Select><p className="text-xs text-muted-foreground">{t('No source references are currently available? Add a source to the project source registry before approval.','إذا لم تتوفر مراجع، أضف المصدر إلى سجل مصادر المشروع قبل الاعتماد.')}</p></div>
        <div className="md:col-span-2"><Button type="submit" disabled={busy || !selectedTheme}><Plus className="mr-2 size-4"/>{t('Create annotation draft','إنشاء مسودة الإسناد')}</Button></div>
      </form></CardContent>
    </Card>
    <Card><CardHeader><CardTitle>{t('Semantic theme relations','العلاقات الدلالية بين الموضوعات')}</CardTitle><CardDescription>{t('Relations are evidence-backed claims and remain reviewable independently of the hierarchy.','العلاقات ادعاءات موثقة بالأدلة وتخضع للمراجعة بصورة مستقلة عن التسلسل الهرمي.')}</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        <form onSubmit={createRelation} className="grid gap-3 md:grid-cols-2">
          <div className="space-y-2"><label className="text-sm font-medium">{t('Related theme','الموضوع المرتبط')}</label><Select value={relationTarget} onValueChange={setRelationTarget}><SelectTrigger><SelectValue placeholder={t('Choose a theme','اختر موضوعًا')}/></SelectTrigger><SelectContent>{themes.filter(x=>x.id!==selectedTheme&&x.status!=='retired').map(x=><SelectItem key={x.id} value={x.id}>{labelOf(x)}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-2"><label className="text-sm font-medium">{t('Relation type','نوع العلاقة')}</label><Select value={relationType} onValueChange={setRelationType}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{['related_to','overlaps_with','contrasts_with','prerequisite_for','part_of','manifestation_of','cause_of','result_of'].map(x=><SelectItem key={x} value={x}>{x}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-2 md:col-span-2"><label className="text-sm font-medium">{t('Relation evidence','دليل العلاقة')}</label><Textarea value={relationEvidence} onChange={e=>setRelationEvidence(e.target.value)} required rows={2}/></div>
          <div className="md:col-span-2 flex gap-2"><Button type="submit" disabled={busy||!selectedTheme||!relationTarget||(!sourceId&&!editingRelationId)}>{editingRelationId?t('Save relation','حفظ العلاقة'):t('Create relation draft','إنشاء مسودة العلاقة')}</Button>{editingRelationId&&<Button type="button" variant="outline" disabled={busy} onClick={()=>{setEditingRelationId(null);setEditingRelationSources([]);setRelationEvidence('');}}>{t('Cancel','إلغاء')}</Button>}</div>
        </form>
        {relations.length>0&&<div className="space-y-2">{relations.map(r=><div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm"><div><span className="font-medium">{r.relation_type}</span><span className="text-muted-foreground"> · {r.evidence_note} · {r.review_status} · {r.source_count} {t('sources','مراجع')}</span></div>{(r.subject_theme_id===selectedTheme&&(r.review_status==='draft'||r.review_status==='rejected'))&&<><Button size="sm" variant="outline" disabled={busy} onClick={()=>void editRelation(r)}>{t('Edit','تعديل')}</Button><Button size="sm" disabled={busy} onClick={()=>void relationAction(r,'submit')}>{t('Submit','إرسال')}</Button></>}{r.review_status==='under_review'&&<><Button size="sm" variant="outline" disabled={busy} onClick={()=>void relationAction(r,'reject')}>{t('Reject','رفض')}</Button><Button size="sm" disabled={busy} onClick={()=>void relationAction(r,'approve')}>{t('Approve','اعتماد')}</Button></>}{r.review_status!=='superseded'&&<Button size="sm" variant="outline" disabled={busy} onClick={()=>void supersedeRelation(r.id)}>{t('Supersede','استبدال')}</Button>}</div>)}</div>}
      </CardContent>
    </Card>
    <Card><CardHeader><CardTitle>{t('Editorial audit timeline','سجل التدقيق التحريري')}</CardTitle><CardDescription>{t('Append-only history with actor and request correlation.','سجل غير قابل للتعديل مع هوية المنفذ ومعرّف الطلب.')}</CardDescription></CardHeader><CardContent className="space-y-2">
      {events.length===0&&<p className="text-sm text-muted-foreground">{t('No events recorded yet.','لا توجد أحداث مسجلة بعد.')}</p>}
      {events.map(event=><div key={event.id} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2 text-xs"><div><span className="font-semibold">{event.event_type}</span><span className="text-muted-foreground"> · {event.actor_ref||t('System','النظام')} · {new Date(event.created_at).toLocaleString()}</span></div><code className="max-w-48 truncate text-muted-foreground" title={event.request_id||''}>{event.request_id||'—'}</code></div>)}
    </CardContent></Card>
    <Card><CardHeader><CardTitle>{t('Annotation review queue','قائمة مراجعة الإسنادات')}</CardTitle><CardDescription>{t('Independent reviewers approve only when a supporting source citation is attached.','لا يعتمد المراجع المستقل الإسناد إلا بوجود مرجع داعم.')}</CardDescription></CardHeader>
      <CardContent>{assignments.length===0 ? <p className="py-6 text-center text-muted-foreground">{t('No annotations awaiting review.','لا توجد إسنادات بانتظار المراجعة.')}</p> : <div className="space-y-3">{assignments.map(item=><div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"><div className="space-y-1"><div className="font-medium">{item.theme_label} · {item.surah_number}:{item.ayah_number}</div><p className="text-sm text-muted-foreground">{item.evidence_note}</p><p className="text-xs text-muted-foreground">{t('Supporting references','المراجع الداعمة')}: {item.supporting_sources}</p></div><div className="flex gap-2">{(item.review_status==='draft'||item.review_status==='rejected') ? <><Button size="sm" variant="outline" disabled={busy} onClick={()=>void updateAssignment(item)}>{t('Edit','تعديل')}</Button><Button size="sm" disabled={busy} onClick={()=>void assignmentAction(item.id,'submit')}>{t('Submit for review','إرسال للمراجعة')}</Button></> : item.review_status==='under_review' ? <><Button size="sm" variant="outline" disabled={busy} onClick={()=>void assignmentAction(item.id,'reject')}>{t('Reject','رفض')}</Button><Button size="sm" variant="outline" disabled={busy} onClick={()=>void assignmentAction(item.id,'supersede')}>{t('Supersede','استبدال')}</Button><Button size="sm" disabled={busy || item.supporting_sources<1} onClick={()=>void assignmentAction(item.id,'approve')}>{t('Approve','اعتماد')}</Button></> : <Button size="sm" variant="outline" disabled={busy} onClick={()=>void assignmentAction(item.id,'supersede')}>{t('Supersede','استبدال')}</Button>}</div></div>)}</div>}</CardContent>
    </Card>
    <Card><CardHeader><CardTitle>{t('Theme taxonomy','شجرة الموضوعات')}</CardTitle><CardDescription>{t('Up to 500 nodes. Publishing requires the reviewer permission; only published nodes are exposed publicly.','حتى 500 عقدة. النشر يتطلب صلاحية المراجع، ولا تظهر للعامة إلا العقد المنشورة.')}</CardDescription></CardHeader>
      <CardContent>{loading ? <p className="py-8 text-center text-muted-foreground">{t('Loading…','جارٍ التحميل…')}</p> : themes.length === 0 ? <p className="py-8 text-center text-muted-foreground">{t('No themes in this view.','لا توجد موضوعات في هذا العرض.')}</p> :
        <div className="space-y-3">{themes.map(theme=><div key={theme.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
          <div className="min-w-0 space-y-1"><div className="flex flex-wrap items-center gap-2"><span className="font-medium">{labelOf(theme)}</span><Badge variant="outline">{statusLabel(theme.status)}</Badge><Badge variant="secondary">{theme.node_kind}</Badge></div><p className="text-xs text-muted-foreground" dir="ltr">{theme.slug} · {theme.id}</p>{theme.definition && <p className="text-sm text-muted-foreground">{theme.definition}</p>}{theme.status === 'draft' && <div className="flex flex-wrap gap-2 pt-2"><Button size="sm" variant="outline" disabled={busy} onClick={()=>void addLabel(theme)}>{t('Add label','إضافة تسمية')}</Button>{theme.labels?.map(item=><span key={item.id} className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs">{item.locale}: {item.label}<button type="button" className="underline" disabled={busy} onClick={()=>void editLabel(theme,item)}>{t('Edit','تعديل')}</button><button type="button" className="underline text-destructive" disabled={busy} onClick={()=>void removeLabel(theme,item)}>{t('Delete','حذف')}</button></span>)}</div>}</div>
          <div className="flex flex-wrap gap-2">
            {theme.status === 'draft' && <><Button size="sm" variant="outline" disabled={busy} onClick={()=>void saveDraft(theme)}>{t('Edit definition','تعديل التعريف')}</Button><Button size="sm" disabled={busy} onClick={()=>void action(theme.id,'submit')}><Send className="mr-1 size-3"/>{t('Submit','إرسال')}</Button></>}
            {theme.status === 'under_review' && <Button size="sm" disabled={busy} onClick={()=>void action(theme.id,'approve')}><CheckCircle2 className="mr-1 size-3"/>{t('Approve & publish','اعتماد ونشر')}</Button>}
            {theme.status === 'published' && <Button size="sm" variant="outline" disabled={busy} onClick={()=>void retireTheme(theme.id)}>{t('Retire','إيقاف')}</Button>}
          </div>
        </div>)}</div>}
      </CardContent>
    </Card>
  </div>;
}
