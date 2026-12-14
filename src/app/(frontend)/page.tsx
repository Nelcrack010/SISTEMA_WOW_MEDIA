import LoginScreen from '@/components/LoginScreen'
import WowmediaDashboard from '@/components/WowmediaDashboard'
import { getCurrentAppUser, listAppUsers } from '@/lib/app-auth'
import { getLiveState } from '@/lib/wowmedia-store'

export const dynamic = 'force-dynamic'

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>
}) {
  const user = await getCurrentAppUser()
  if (!user) return <LoginScreen error={(await searchParams).error} />

  const [managedUsers, initialState] = await Promise.all([
    user.role === 'administrador' ? listAppUsers(user) : Promise.resolve([]),
    getLiveState(),
  ])

  return (
    <WowmediaDashboard
      user={{ name: user.name, username: user.username, email: user.email, role: user.role }}
      managedUsers={managedUsers.map((member) => ({
        id: String(member.id),
        name: member.name,
        username: member.username,
        email: member.email,
        role: member.role,
      }))}
      initialState={initialState}
    />
  )
}
