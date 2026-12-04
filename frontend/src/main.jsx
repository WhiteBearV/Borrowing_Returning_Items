import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
// ฟอนต์เก็บในโปรเจกต์เอง ไม่ดึงจาก Google (เซิร์ฟเวอร์อยู่ในเครือข่ายคณะ) · Inter ไม่มีตัวไทย → IBM Plex Sans Thai ทำตัวไทย
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/ibm-plex-sans-thai/thai-400.css'
import '@fontsource/ibm-plex-sans-thai/thai-500.css'
import '@fontsource/ibm-plex-sans-thai/thai-600.css'
import '@fontsource/ibm-plex-sans-thai/thai-700.css'
import './index.css'
import { registerServiceWorker } from './utils/push.js'

registerServiceWorker()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
