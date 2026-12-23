import SkeletonPage, { SkeletonCards } from '@/app/_components/Skeleton'

export default function WebsiteLoading() {
  return (
    <SkeletonPage>
      <SkeletonCards count={8} minWidth={320} lines={1} chips={1} />
    </SkeletonPage>
  )
}
