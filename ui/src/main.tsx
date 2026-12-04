import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { ChartTipProvider } from './components/ChartTip'
import './tokens.css'
import './styles.css'
import './theme.css'

createRoot(document.getElementById('root')!).render(<StrictMode><ChartTipProvider><App /></ChartTipProvider></StrictMode>)
