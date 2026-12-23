import SkeletonPage, { SkeletonCards } from '@/app/_components/Skeleton'

export default function GeneralLeadsLoading() {
  return (
    <SkeletonPage>
      <SkeletonCards count={4} minWidth={340} lines={2} chips={1} />
    </SkeletonPage>
  )
}
