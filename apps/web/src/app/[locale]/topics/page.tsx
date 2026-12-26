import { TopicsExplorer, type PublicTopicItem } from '@/components/knowledge/topics-explorer';
import { getKnowledgeSummary, listKnowledgeItems } from '@/lib/qke-qul-knowledge';

export const dynamic = 'force-dynamic';

export default async function TopicsPage({
  params
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const [summary, initial] = await Promise.all([
    getKnowledgeSummary(),
    listKnowledgeItems('topics', { publicOnly: true, limit: 24, offset: 0 }).catch(() => ({
      total: 0,
      items: []
    }))
  ]);

  return (
    <TopicsExplorer
      locale={locale}
      initialItems={initial.items as PublicTopicItem[]}
      initialTotal={initial.total}
      summary={{
        topics: summary.topics,
        mutashabihat: summary.mutashabihat,
        similarAyahs: summary.similarAyahs,
        divisions: summary.divisions
      }}
    />
  );
}
