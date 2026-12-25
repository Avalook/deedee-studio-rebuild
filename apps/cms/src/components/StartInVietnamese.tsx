'use client'

import { useLocale } from '@payloadcms/ui'
import { usePathname, useRouter } from 'next/navigation'
import React, { useEffect } from 'react'

/**
 * Around every admin page. The admin remembers the language that was edited last, but a new entry has to start in
 * Vietnamese: made in English it would have no words on the Vietnamese site.
 */
export function StartInVietnamese({ children }: { children?: React.ReactNode }) {
  const { code } = useLocale()
  const path = usePathname()
  const router = useRouter()
  useEffect(() => {
    if (code === 'en' && /\/collections\/[^/]+\/create$/.test(path)) router.replace(`${path}?locale=vi`)
  }, [code, path, router])
  return <>{children}</>
}
