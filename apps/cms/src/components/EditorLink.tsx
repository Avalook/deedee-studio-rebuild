'use client'

import { useDocumentInfo, useFormFields } from '@payloadcms/ui'

export function EditorLink() {
  const { id } = useDocumentInfo()
  const engine = useFormFields(([fields]) => fields?.engine?.value)
  const kind = useFormFields(([fields]) => String(fields?.kind?.value ?? ''))
  if (!id) return <p>Lưu trang trước, sau đó mở trình kéo thả.</p>
  if (kind.endsWith('-template'))
    return (
      <p>
        Đây là khuôn chung của mọi trang {kind === 'project-template' ? 'dự án' : 'bài viết'}, không sửa bằng kéo thả. Nội dung từng{' '}
        {kind === 'project-template' ? <a href="/admin/collections/projects">dự án</a> : <a href="/admin/collections/posts">bài viết</a>} sửa ở mục riêng.
      </p>
    )
  // Every ordinary page opens in the studio. '/editor' stays for a page an admin has put back to its old layout.
  const path = engine === 'grapes' ? '/admin/studio' : '/editor'
  return (
    <p>
      <a className="btn btn--style-primary btn--size-medium" href={`${path}/${encodeURIComponent(String(id))}`}>
        Sửa trang bằng kéo thả →
      </a>
    </p>
  )
}
