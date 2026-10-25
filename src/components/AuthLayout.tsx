import type { ReactNode } from 'react'

export default function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <main className="min-h-screen bg-canvas flex flex-col items-center justify-center p-5 font-sans">
      <div className="w-full max-w-lg">
        <div className="flex items-center gap-2 justify-center mb-6">
          <div className="w-9 h-9 rounded bg-orange-500 text-white flex items-center justify-center font-bold">O</div>
          <span className="text-lg font-semibold text-navy-700">Oblicua CRM</span>
        </div>
        <div className="bg-white border border-border-light rounded-xl p-6 sm:p-8">
          <h1 className="font-serif text-2xl text-navy-700 mb-2">{title}</h1>
          {subtitle && <p className="text-sm text-navy-500 mb-6">{subtitle}</p>}
          {children}
        </div>
      </div>
    </main>
  )
}
