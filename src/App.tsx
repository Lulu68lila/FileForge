import { lazy, Suspense, useEffect } from 'react'
import { HashRouter, Route, Routes, useLocation } from 'react-router-dom'
import { MotionConfig, motion } from 'framer-motion'
import { LoaderCircle } from 'lucide-react'
import { useSettings } from '@/stores/settings'
import { Sidebar } from '@/components/layout/Sidebar'
import { TopBar } from '@/components/layout/TopBar'
import { CommandPalette } from '@/components/layout/CommandPalette'
import { ShortcutsDialog, useGlobalShortcuts } from '@/components/layout/Shortcuts'
import { Onboarding } from '@/components/layout/Onboarding'
import { ConfirmHost } from '@/components/ui/Dialog'
import { Toaster } from '@/components/ui/Toaster'
import { HomePage } from '@/pages/HomePage'
import { UpdateBanner } from '@/components/layout/UpdateBanner'

// Tool pages are split into their own chunks; PDF.js in particular is only loaded when needed.
const ConverterPage = lazy(() => import('@/modules/converter/ConverterPage'))
const PdfPage = lazy(() => import('@/modules/pdf/PdfPage'))
const ImagesPage = lazy(() => import('@/modules/images/ImagesPage'))
const CompressionPage = lazy(() => import('@/modules/compression/CompressionPage'))
const RenamerPage = lazy(() => import('@/modules/renamer/RenamerPage'))
const DuplicatesPage = lazy(() => import('@/modules/duplicates/DuplicatesPage'))
const OrganizerPage = lazy(() => import('@/modules/organizer/OrganizerPage'))
const HistoryPage = lazy(() => import('@/pages/HistoryPage'))
const SettingsPage = lazy(() => import('@/pages/SettingsPage'))
const AboutPage = lazy(() => import('@/pages/AboutPage'))

function PageFallback() {
  return (
    <div className="flex h-64 items-center justify-center text-subtle">
      <LoaderCircle size={18} className="animate-spin" />
    </div>
  )
}

function Content() {
  const location = useLocation()
  return (
    <main id="main-content" tabIndex={-1} className="relative min-h-0 flex-1 outline-none overflow-hidden rounded-tl-xl border-t border-l border-line bg-surface">
      <div id="content-scroll" className="h-full overflow-y-auto">
        <UpdateBanner />
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="mx-auto w-full max-w-[1280px] px-8 pt-7 pb-12"
        >
          <Suspense fallback={<PageFallback />}>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/converter" element={<ConverterPage />} />
              <Route path="/pdf" element={<PdfPage />} />
              <Route path="/images" element={<ImagesPage />} />
              <Route path="/compression" element={<CompressionPage />} />
              <Route path="/renamer" element={<RenamerPage />} />
              <Route path="/duplicates" element={<DuplicatesPage />} />
              <Route path="/organizer" element={<OrganizerPage />} />
              <Route path="/history" element={<HistoryPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="*" element={<HomePage />} />
            </Routes>
          </Suspense>
        </motion.div>
      </div>
    </main>
  )
}

function Shell() {
  useGlobalShortcuts()
  const reduceMotion = useSettings((s) => s.settings?.reduceMotion ?? false)

  useEffect(() => {
    // Dropping a file outside a drop zone must never navigate the window to it.
    const prevent = (e: DragEvent) => e.preventDefault()
    window.addEventListener('dragover', prevent)
    window.addEventListener('drop', prevent)
    return () => {
      window.removeEventListener('dragover', prevent)
      window.removeEventListener('drop', prevent)
    }
  }, [])

  return (
    <MotionConfig reducedMotion={reduceMotion ? 'always' : 'user'}>
      <div className="flex h-full flex-col bg-window">
        <a
          href="#main-content"
          onClick={(e) => {
            e.preventDefault()
            document.getElementById('main-content')?.focus()
          }}
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[300] focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-[13px] focus:font-medium focus:text-accent-fg"
        >
          Skip to main content
        </a>
        <TopBar />
        <div className="flex min-h-0 flex-1">
          <Sidebar />
          <Content />
        </div>
      </div>
      <CommandPalette />
      <ShortcutsDialog />
      <ConfirmHost />
      <Onboarding />
      <Toaster />
    </MotionConfig>
  )
}

export function App() {
  return (
    <HashRouter>
      <Shell />
    </HashRouter>
  )
}
