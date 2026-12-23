import path from 'path'

// The CMS is always started from apps/cms (package scripts and scripts/dev.sh).
export const REPO_ROOT = process.env.DD_ROOT || path.resolve(process.cwd(), '../..')
// DD_VAR lets several local instances run from one checkout, each with its own media and releases.
export const VAR_DIR = process.env.DD_VAR || path.join(REPO_ROOT, 'var')
export const MEDIA_DIR = path.join(VAR_DIR, 'media')
