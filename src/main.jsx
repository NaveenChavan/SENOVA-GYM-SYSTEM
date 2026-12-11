import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import AttendanceKiosk from './components/AttendanceKiosk.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import { ThemeProvider } from './components/ui/ThemeProvider'
import { UIProvider } from './context/UIContext'
import { windowErrorPayload, rejectionPayload } from '../shared/rendererError.js'

// A0-T4b: process-level failures must reach the log too, not only React render
// errors. main.js keeps only a fixed diagnostic and packaged frame locations.
function reportRendererError(payload) {
  try {
    window.electron?.ipcRenderer?.send("renderer-error", payload)
  } catch {
    // Reporting must never throw while the UI is already broken.
  }
}

window.addEventListener("error", (event) => reportRendererError(windowErrorPayload(event)))
window.addEventListener("unhandledrejection", (event) =>
  reportRendererError(rejectionPayload(event?.reason)),
)

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ThemeProvider defaultTheme="system">
      <UIProvider>
        <ErrorBoundary>
          {window.attendanceKiosk ? <AttendanceKiosk /> : <App />}
        </ErrorBoundary>
      </UIProvider>
    </ThemeProvider>
  </StrictMode>,
)