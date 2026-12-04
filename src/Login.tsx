import { useEffect, useState } from 'react'
import { App } from './App'
import { connect, login, onAccount } from './cloud'

const ERRORS: Record<string, string> = {
  'auth/invalid-credential': 'E-Mail/Kontoname oder Passwort ist falsch.',
  'auth/invalid-email': 'E-Mail/Kontoname oder Passwort ist falsch.',
  'auth/too-many-requests': 'Zu viele Versuche. Bitte in ein paar Minuten nochmals probieren.',
  'auth/network-request-failed': 'Keine Internetverbindung.',
}

// Entry of the hosted planner.
export function Login() {
  const [account, setAccount] = useState<string | null>() // undefined until Firebase knows
  const [error, setError] = useState('')
  useEffect(() => onAccount(setAccount), [])
  if (account === undefined) return <main><p role="status">Lädt…</p></main>
  if (account) return <App key={account} connect={(onDb, onStatus) => connect(account, onDb, onStatus)} />
  return (
    <main>
      <form className="card login" onSubmit={(e) => {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        setError('')
        login(String(data.get('name')), String(data.get('password'))).catch((e: { code?: string; message: string }) => setError(ERRORS[e.code ?? ''] ?? e.message))
      }}>
        <h1>HockeyCoach</h1>
        <label>E-Mail oder Kontoname <input name="name" required autoComplete="username" autoCapitalize="none" /></label>
        <label>Passwort <input name="password" type="password" required autoComplete="current-password" /></label>
        <button className="primary">Anmelden</button>
        <p role="alert" className="problems">{error}</p>
      </form>
    </main>
  )
}
