import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { setLanguage } from '../../../shared/language'
import { App } from './App'
import './index.css'

// 控制台面向组织管理员，中文优先；界面的字全部来自 shared/strings 的 console 域
setLanguage('zh')

const root = document.getElementById('root')
if (!root) throw new Error('控制台缺 #root')

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
