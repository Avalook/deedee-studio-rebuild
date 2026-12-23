// Addresses are absolute only when the publisher knows where the site is served.
import { loadSnapshot, routes } from '../lib/site';

export function GET() {
  const origin = (process.env.SITE_URL || '').replace(/\/$/, '');
  const urls = routes(loadSnapshot()).map((route) => `<url><loc>${origin}${encodeURI(route.path).replace(/&/g, '&amp;')}</loc></url>`);
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`, {
    headers: { 'Content-Type': 'application/xml' },
  });
}
