import { notFound } from 'next/navigation';
import { TopicDetailView } from '@/components/knowledge/topic-detail-view';
import { getPublicTopicDetail } from '@/lib/qke-qul-knowledge';

export const dynamic = 'force-dynamic';

export default async function TopicDetailPage({
  params
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const detail = await getPublicTopicDetail(decodeURIComponent(id), {
    verseOffset: 0,
    verseLimit: 24
  }).catch(() => null);

  if (!detail) notFound();

  return <TopicDetailView locale={locale} initialDetail={detail} />;
}
