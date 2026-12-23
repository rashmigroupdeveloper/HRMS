import { useMutation } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { FormError } from '@/components/FormError'
import { useCurrentUser } from '@/hooks/useCurrentUser'
import { orpc } from '@/lib/orpc'
import { AuthLayout } from './components/AuthLayout'

export function AtsSignInPage() {
  const [params] = useSearchParams()
  const user = useCurrentUser()
  const authorize = useMutation(orpc.accounts.ats.authorize.mutationOptions({
    onSuccess: result => window.location.replace(result.redirect),
  }))
  return (
    <AuthLayout eyebrow="Recruitment" title="Continue to ATS">
      <p className="text-sm">Use the ATS account linked to {user.data?.name} ({user.data?.employeeCode}). Your ATS permissions apply.</p>
      <FormError error={authorize.error} />
      <Button className="mt-4 w-full" disabled={!user.data || authorize.isPending} onClick={() => authorize.mutate({
        clientId: params.get('clientId') ?? '', redirectUri: params.get('redirectUri') ?? '',
        challenge: params.get('challenge') ?? '', state: params.get('state') ?? '',
      })}>{authorize.isPending ? 'Connecting…' : 'Continue to ATS'}</Button>
      <Link className="mt-3 block text-center text-sm underline" to="/">Back to HRMS</Link>
    </AuthLayout>
  )
}
