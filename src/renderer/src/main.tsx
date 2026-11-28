import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
// Fonts ship inside the bundle: no CDN, no network, no fallback jump.
import '@fontsource-variable/sora'
import '@fontsource-variable/inter'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
