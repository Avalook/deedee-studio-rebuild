// Separate root layout: the public site's CSS must not mix with the Payload admin's.
import '@puckeditor/core/puck.css'
import '@dd/ui/styles.css'
import './editor.css'

import React from 'react'

export default function EditorLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body className="dd-editor">{children}</body>
    </html>
  )
}
