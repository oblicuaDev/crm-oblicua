import type { ReactNode } from 'react'
import { LOGO_LOGIN, brand } from '../lib/brand'

export default function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <main className="min-h-screen bg-auth flex flex-col items-center justify-center p-5 font-sans">
      <div className="w-full max-w-lg">
        <img src={LOGO_LOGIN} alt={brand.company} width={48} height={48} className="w-12 h-12 mx-auto mb-6 object-contain" />
        <div className="bg-card border border-border-light rounded-xl p-6 sm:p-8">
          <h1 className="font-serif text-2xl text-navy-700 mb-2">{title}</h1>
          {subtitle && <p className="text-sm text-navy-500 mb-6">{subtitle}</p>}
          {children}
        </div>
      </div>
    </main>
  )
}
