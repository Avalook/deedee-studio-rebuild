'use client'

import { useDocumentInfo, useFormFields } from '@payloadcms/ui'

export function EditorLink() {
  const { id } = useDocumentInfo()
  const engine = useFormFields(([fields]) => fields?.engine?.value)
  if (!id) return <p>Lưu trang trước, sau đó mở trình soạn trực quan.</p>
  const path = engine === 'grapes' ? '/admin/studio' : '/editor'
  return (
    <p>
      <a className="btn btn--style-primary btn--size-medium" href={`${path}/${encodeURIComponent(String(id))}`}>
        Mở trình soạn trực quan ({engine === 'grapes' ? 'GrapesJS' : 'Puck'}) →
      </a>
    </p>
  )
}
