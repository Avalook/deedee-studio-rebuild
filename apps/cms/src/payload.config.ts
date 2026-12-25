import { postgresAdapter } from '@payloadcms/db-postgres'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { vi } from '@payloadcms/translations/languages/vi'
import path from 'path'
import { buildConfig } from 'payload'
import { fileURLToPath } from 'url'
import sharp from 'sharp'

import { DESKTOP, ensureAppUser } from './desktop'
import { migrations } from './migrations'
import { Users } from './collections/Users'
import { Media } from './collections/Media'
import { Partners, Posts, Projects, Testimonials } from './collections/content'
import { Pages } from './collections/Pages'
import { Releases } from './collections/Releases'
import { Templates } from './collections/Templates'
import { Settings } from './globals/Settings'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)
const cmsPort = process.env.CMS_PORT || '3500'
// PUBLIC_CMS_URL is the address people type on a server, e.g. https://admin.example.
const publicUrl = process.env.PUBLIC_CMS_URL
const origins = publicUrl ? [publicUrl] : [`http://localhost:${cmsPort}`, `http://127.0.0.1:${cmsPort}`]

export default buildConfig({
  admin: {
    user: Users.slug,
    importMap: { baseDir: path.resolve(dirname) },
    dateFormat: 'HH:mm dd/MM/yyyy',
    components: {
      graphics: { Icon: '/components/HomeIcon#HomeIcon' },
      beforeDashboard: ['/components/PublishPanel#PublishPanel'],
      actions: ['/components/ReleaseBell#ReleaseBell'],
      providers: ['/components/ReleaseBell#ReleaseNews', '/components/StartInVietnamese#StartInVietnamese'],
      afterNavLinks: ['/components/ContactsLink#ContactsLink'],
      views: {
        studio: { Component: '/components/studio/StudioView#StudioView', path: '/studio/:id' },
        guide: { Component: '/components/GuideView#GuideView', path: '/huong-dan' },
        contacts: { Component: '/components/ContactsView#ContactsView', path: '/lien-he' },
      },
    },
    meta: { titleSuffix: ' · DeeDee Studio' },
  },
  collections: [Pages, Projects, Posts, Testimonials, Partners, Media, Templates, Releases, Users],
  globals: [Settings],
  // The admin speaks Vietnamese; the two content languages are set below.
  i18n: {
    supportedLanguages: { vi },
    fallbackLanguage: 'vi',
    translations: {
      vi: {
        general: { collections: 'Nội dung', globals: 'Cấu hình chung', dashboard: 'Trang chính' },
        // "Published" would sound like "visitors see it", but that takes "Đăng website" on the home screen.
        version: {
          publishChanges: 'Duyệt để đăng',
          publish: 'Duyệt',
          unpublish: 'Bỏ duyệt',
          publishing: 'Đang duyệt',
          published: 'Đã duyệt',
          currentlyPublished: 'Bản đã duyệt',
          draftHasPublishedVersion: 'Nháp (có bản đã duyệt)',
        },
      },
    },
  },
  localization: {
    locales: [
      { code: 'vi', label: 'Tiếng Việt' },
      { code: 'en', label: 'English' },
    ],
    defaultLocale: 'vi',
    fallback: true,
  },
  editor: lexicalEditor(),
  // Nothing uses GraphQL; off, it cannot be a second door (first-user registration, listings).
  graphQL: { disable: true },
  // Browsers share cookies between ports of localhost: without a prefix, logging into one
  // instance logs you out of the other.
  cookiePrefix: process.env.COOKIE_PREFIX || 'payload-m11',
  csrf: origins,
  cors: origins,
  secret: process.env.PAYLOAD_SECRET || '',
  typescript: { outputFile: path.resolve(dirname, 'payload-types.ts') },
  db: postgresAdapter({
    pool: { connectionString: process.env.DATABASE_URL || '' },
    migrationDir: path.resolve(dirname, 'migrations'),
    // Schema changes only through migrations, in development as well.
    push: false,
    // The app has nobody to run "payload migrate": it brings its database up to date when it starts.
    ...(DESKTOP ? { prodMigrations: migrations } : {}),
  }),
  onInit: ensureAppUser,
  // GitHub, where the app keeps files, refuses anything over 100 MB.
  upload: { limits: { fileSize: (DESKTOP ? 95 : 200) * 1024 * 1024 } },
  sharp,
  plugins: [],
})
