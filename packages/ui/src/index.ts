// @dd/ui: the Puck config shared by the editor (CMS) and the static public site.
import type { Config, Data } from '@puckeditor/core'
import { createElement } from 'react'
import { Page } from './blocks/chrome'
import { Awards, Hero, NewsList, Partners, ProjectGrid, Services, Testimonials } from './blocks/home'
import { Button, Canvas, Grid, Heading, Image, Section, Spacer, Stack, Text, Video } from './blocks/layout'
import { Band, Jobs, PageHero, Tiles } from './blocks/pages'
import { ContactForm, PostArticle, ProjectDetail, ProjectLibrary, WorkHero } from './blocks/work'
import { select, yesNo } from './fields'
import { ctxOf } from './lib/ctx'

export const puckConfig: Config = {
  categories: {
    layout: { title: 'Layout', components: ['Section', 'Grid', 'Stack', 'Canvas', 'Spacer'] },
    basic: { title: 'Content', components: ['Heading', 'Text', 'Image', 'Button', 'Video'] },
    deedee: { title: 'DeeDee blocks', components: ['Hero', 'Partners', 'Services', 'ProjectGrid', 'Awards', 'NewsList', 'Testimonials', 'WorkHero', 'ProjectLibrary', 'ContactForm', 'PageHero', 'Tiles', 'Band', 'Jobs'] },
    templates: { title: 'Templates', components: ['ProjectDetail', 'PostArticle'], defaultExpanded: false },
  },
  components: {
    Section, Grid, Stack, Canvas, Spacer, Heading, Text, Image, Button, Video,
    Hero, Partners, Services, ProjectGrid, Awards, NewsList, Testimonials, WorkHero, ProjectLibrary, ContactForm, PageHero, Tiles, Band, Jobs, ProjectDetail, PostArticle,
  },
  root: {
    fields: {
      header: select('Header', [['cream', 'Cream bar'], ['overlay', 'Over the first section'], ['overlay-desktop', 'Over the first section (desktop only)'], ['dark', 'Black bar'], ['none', 'Hidden']]),
      darkPhone: yesNo('Black header on phones'),
      footer: yesNo('Footer'),
    },
    defaultProps: { header: 'cream', darkPhone: false, footer: true },
    render: ({ children, header, darkPhone, footer, puck }: any) =>
      createElement(Page, { ctx: ctxOf(puck), header, darkPhone, footer: footer !== false }, children),
  },
}

/** Widths for <Puck viewports>: one per breakpoint of the block styles. */
export const viewports = [
  { width: 390, height: 'auto' as const, label: 'Mobile', icon: 'Smartphone' as const },
  { width: 820, height: 'auto' as const, label: 'Tablet', icon: 'Tablet' as const },
  { width: 1280, height: 'auto' as const, label: 'Desktop', icon: 'Monitor' as const },
]

/** Schema version 1 is the first; later versions add steps here. */
export function migrateLayout(data: Data, fromVersion: number): Data {
  if (fromVersion > 1) throw new Error(`Layout from newer schema ${fromVersion}; update @dd/ui first`)
  return data
}

export { BREAKPOINTS } from './lib/style'
export type { Box, Design, Layer, Place } from './lib/style'
export type { Ctx } from './lib/ctx'
export { shield } from './lib/ctx'
export { SHORT_FORM_FIELDS } from './blocks/work'
