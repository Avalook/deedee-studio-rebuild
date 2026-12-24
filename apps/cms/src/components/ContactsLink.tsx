import { DESKTOP } from '../desktop'

/** In the left menu, under the collections. The app has no forms service, so nothing to show there. */
export function ContactsLink() {
  if (DESKTOP) return null
  return (
    <a className="nav__link" href="/admin/lien-he">
      <span className="nav__link-label">Khách liên hệ</span>
    </a>
  )
}
