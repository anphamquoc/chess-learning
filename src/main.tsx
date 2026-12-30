import { createRoot } from 'react-dom/client'
import { App } from './App'
import { registerOfflineApp } from './pwa'
import './styles.css'

const root = document.getElementById('root')

if (!root) throw new Error('App root is missing.')

createRoot(root).render(<App />)
void registerOfflineApp()
