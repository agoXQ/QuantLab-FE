import type { ReactNode } from 'react'
import './access.css'

export function AccessPage({title, children, links, compact}:{
  title:string, children:ReactNode, links?:ReactNode, compact?:boolean
}) {
  return <main className="ql-access">
    <div className={compact ? 'qa-wrap qa-compact' : 'qa-wrap'}>
      <header>
        <div className="qa-brand">
          <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
            <rect width="26" height="26" rx="7" fill="#61e7b3"/>
            <path d="M6 18v-5m5 5V8m5 10v-7m5 7V5" stroke="#0a2924" strokeWidth="2.5"/>
          </svg>
          QuantLab <span>/</span> <span>MCP</span>
        </div>
        {links && <nav>{links}</nav>}
      </header>
      <h1>{title}</h1>
      {children}
    </div>
  </main>
}
