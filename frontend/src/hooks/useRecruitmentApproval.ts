import { useQuery } from '@tanstack/react-query'
import { orpc } from '@/lib/orpc'

export function useRecruitmentApproval(id: number) {
  return useQuery({ ...orpc.candidates.recruitment.view.queryOptions({ input: { id } }), refetchInterval: 30_000 })
}

export function useRecruitmentInbox() {
  return useQuery({ ...orpc.candidates.recruitment.inbox.queryOptions(), refetchInterval: 45_000 })
}
