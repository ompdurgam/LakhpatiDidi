import { Suspense, useEffect } from "react"
import { Outlet } from "react-router"

import { ErrorBoundary } from "@/components/ui/ErrorBoundary"
import { PageSkeleton } from "@/components/ui/PageSkeleton"
import { Toast } from "@/components/ui/Toast"
import { ApplicationDrawer } from "@/features/applications/ApplicationDrawer"
import { useTr } from "@/i18n/tr"
import { useSession } from "@/stores/session"
import { useUi } from "@/stores/ui"

import { preloadRole } from "../featureChunks"
import { BottomTabs } from "./BottomTabs"
import { Header } from "./Header"
import { Sidebar } from "./Sidebar"

/** Sidebar + header frame around every signed-in page. */
export function AppShell() {
  const tr = useTr()
  const role = useSession((s) => s.role)
  const selected = useUi((s) => s.selectedApplication)
  const openApplication = useUi((s) => s.openApplication)
  const notify = useUi((s) => s.notify)
  const menuOpen = useUi((s) => s.menuOpen)
  const setMenuOpen = useUi((s) => s.setMenuOpen)
  const closeDrawer = () => openApplication(null)
  useEffect(() => preloadRole(role), [role])

  return (
    <div className="app-shell">
      <Sidebar />
      <main>
        <Header />
        <ErrorBoundary
          fallbackMessage={tr("इस पेज को लोड करने में त्रुटि हुई।")}
          retryLabel={tr("पुनः प्रयास करें")}
        >
          <Suspense fallback={<PageSkeleton />}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </main>
      {selected && (
        <ApplicationDrawer item={selected} role={role} onClose={closeDrawer} onNotify={notify} />
      )}
      <BottomTabs />
      {menuOpen && <div className="scrim" onClick={() => setMenuOpen(false)} />}
      <Toast />
    </div>
  )
}
