import { createRoot } from 'react-dom/client'
import '../../shared/shell.css'
import { App } from './App'

// Only the desktop app has this; in a browser it is never downloaded.
if ('__TAURI_INTERNALS__' in window) void import('../../desktop/strata/native')
createRoot(document.getElementById('root')!).render(<App />)
