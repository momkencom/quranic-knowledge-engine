import {
  MutashabihatExplorer,
  type PublicMutashabihatItem,
  type PublicSimilarItem
} from '@/components/knowledge/mutashabihat-explorer';
import { listKnowledgeItems } from '@/lib/qke-qul-knowledge';

export const dynamic = 'force-dynamic';

export default async function MutashabihatPage({
  params
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const [mut, sim] = await Promise.all([
    listKnowledgeItems('mutashabihat', { publicOnly: true, limit: 25, offset: 0 }).catch(() => ({
      total: 0,
      items: []
    })),
    listKnowledgeItems('similar', { publicOnly: true, limit: 25, offset: 0 }).catch(() => ({
      total: 0,
      items: []
    }))
  ]);

  return (
    <MutashabihatExplorer
      locale={locale}
      initialMutashabihat={mut.items as PublicMutashabihatItem[]}
      initialMutashabihatTotal={mut.total}
      initialSimilar={sim.items as PublicSimilarItem[]}
      initialSimilarTotal={sim.total}
    />
  );
}
