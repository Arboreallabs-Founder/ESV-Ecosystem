import { getUser } from '@/lib/user'
import { fetchHiddenPipelineIds, fetchNewEntryCounts, fetchPinnedPipelineIds, fetchPipelines } from '@/lib/pipelines'
import PipelineList from './_components/PipelineList'

export default async function PipelinesPage() {
  const [user, pipelines, newCounts, pinnedIds, hiddenIds] = await Promise.all([getUser(), fetchPipelines(), fetchNewEntryCounts(), fetchPinnedPipelineIds(), fetchHiddenPipelineIds()])
  const canManage = ['founder', 'admin'].includes(user?.role ?? '')

  return <PipelineList pipelines={pipelines} canManage={canManage} newCounts={newCounts} pinnedIds={pinnedIds} hiddenIds={hiddenIds} />
}
