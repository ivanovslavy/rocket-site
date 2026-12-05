// Social share card (Open Graph / Twitter) for rocket.reisen.
//
//   node scripts/og-image.mjs generate  -> renders public/og.svg into public/og-image.png
//   node scripts/og-image.mjs check     -> fails the build loudly if dist/ is not share-ready
//
// Wired into npm: `prebuild` runs `generate`, `postbuild` runs `check`.
// Chat apps (WhatsApp, Telegram, ...) only show the big preview when the image is light,
// so the PNG is palette-quantised and must stay under 100 KB at exactly 1200x630.
// The site is a single page, so there is one card. If more pages are ever added, give each
// its own SVG here and its own og:image in its HTML; `check` validates every dist/**/*.html.
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const ORIGIN = 'https://rocket.reisen'
const MAX_BYTES = 100 * 1024
const W = 1200
const H = 630

const fail = (msg) => {
  console.error(`\n[og-image] FAILED: ${msg}\n`)
  process.exit(1)
}

async function generate() {
  const src = join(ROOT, 'public/og.svg')
  const out = join(ROOT, 'public/og-image.png')
  const buf = await sharp(src, { density: 72 })
    .resize(W, H)
    .png({ palette: true, colours: 128, compressionLevel: 9, effort: 10 })
    .toBuffer()
  if (buf.length >= MAX_BYTES) fail(`${out} is ${buf.length} bytes (limit ${MAX_BYTES})`)
  writeFileSync(out, buf)
  console.log(`[og-image] public/og-image.png ${W}x${H}, ${buf.length} bytes`)
}

const htmlFiles = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) return htmlFiles(p)
    return f.endsWith('.html') ? [p] : []
  })

const meta = (html, attr, key) => {
  const re = new RegExp(`<meta\\s+${attr}="${key.replace(/:/g, '\\:')}"\\s+content="([^"]*)"`, 'i')
  return html.match(re)?.[1]
}

async function check() {
  const dist = join(ROOT, 'dist')
  if (!existsSync(dist)) fail('dist/ not found - run the build first')
  const seen = new Map()
  for (const file of htmlFiles(dist)) {
    const html = readFileSync(file, 'utf8')
    const rel = file.slice(dist.length)
    const img = meta(html, 'property', 'og:image')
    if (!img) fail(`${rel}: no og:image`)
    if (!img.startsWith(`${ORIGIN}/`)) fail(`${rel}: og:image must be absolute ${ORIGIN}/..., got "${img}"`)
    if (meta(html, 'name', 'twitter:image') !== img) fail(`${rel}: twitter:image must equal og:image`)
    if (meta(html, 'name', 'twitter:card') !== 'summary_large_image') fail(`${rel}: twitter:card must be summary_large_image`)
    for (const k of ['og:title', 'og:description', 'og:image:alt']) if (!meta(html, 'property', k)) fail(`${rel}: no ${k}`)
    if (meta(html, 'property', 'og:image:width') !== String(W)) fail(`${rel}: og:image:width must be ${W}`)
    if (meta(html, 'property', 'og:image:height') !== String(H)) fail(`${rel}: og:image:height must be ${H}`)
    const path = new URL(img).pathname
    const png = join(dist, path)
    if (!existsSync(png)) fail(`${rel}: ${path} is missing from dist/`)
    const m = await sharp(png).metadata()
    const size = statSync(png).size
    const type = m.format === 'png' ? 'image/png' : m.format === 'jpeg' ? 'image/jpeg' : m.format
    if (m.width !== W || m.height !== H) fail(`${path} is ${m.width}x${m.height}, must be ${W}x${H}`)
    if (size >= MAX_BYTES) fail(`${path} is ${size} bytes, must be under ${MAX_BYTES}`)
    if (meta(html, 'property', 'og:image:type') !== type) fail(`${rel}: og:image:type must be ${type}`)
    if (seen.has(img)) fail(`${rel} shares its card with ${seen.get(img)} - each page needs its own`)
    seen.set(img, rel)
    console.log(`[og-image] ok ${rel} -> ${img} (${W}x${H}, ${size} bytes)`)
  }
  if (!seen.size) fail('no HTML pages found in dist/')
}

const cmd = process.argv[2]
if (cmd === 'generate') await generate()
else if (cmd === 'check') await check()
else fail('usage: node scripts/og-image.mjs generate|check')
