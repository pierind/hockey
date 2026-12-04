import { createRoot } from 'react-dom/client'
import { App } from './App'
import './index.css'

const root = createRoot(document.getElementById('root')!)
// Written out so the local build leaves the login and Firebase out completely.
if (import.meta.env.MODE === 'hosted') import('./Login').then(({ Login }) => root.render(<Login />))
else root.render(<App />)

// Offline cache only for the built app; in development it would serve stale code.
if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {})
