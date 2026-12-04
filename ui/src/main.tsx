import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { installApiRecorder } from './test/recordApi'
import { ChartTipProvider } from './components/ChartTip'
import './tokens.css'
import './styles.css'
import './theme.css'
import './print.css'

installApiRecorder() // dev builds only: records API exchanges for test fixtures when asked
createRoot(document.getElementById('root')!).render(<StrictMode><ChartTipProvider><App /></ChartTipProvider></StrictMode>)
