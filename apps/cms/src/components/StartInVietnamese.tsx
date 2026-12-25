'use client'

import { useLocale } from '@payloadcms/ui'
import { usePathname, useRouter } from 'next/navigation'
import React, { useEffect } from 'react'

/**
 * Around every admin page. The admin remembers the language that was edited last, but a new entry has to start in
 * Vietnamese: made in English it would have no words on the Vietnamese site. The language box stays away until the
 * entry has been saved, since changing it would empty everything typed so far.
 */
export function StartInVietnamese({ children }: { children?: React.ReactNode }) {
  const { code } = useLocale()
  const path = usePathname()
  const router = useRouter()
  const isNew = /\/collections\/[^/]+\/create$/.test(path)
  useEffect(() => {
    if (code === 'en' && isNew) router.replace(`${path}?locale=vi`)
  }, [code, isNew, path, router])
  return (
    <>
      {isNew && <style>{'.app-header__localizer, .app-header__localizer-spacing { display: none; }'}</style>}
      {children}
    </>
  )
}
