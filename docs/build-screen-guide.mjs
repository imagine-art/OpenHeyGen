// The screenshot gallery is the source for both offline and hosted navigation.
import { mkdir, readFile, writeFile, copyFile, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const docs = dirname(fileURLToPath(import.meta.url))
const screens = join(docs, 'screens')
const md = (await readFile(join(screens, 'README.md'), 'utf8')).replaceAll('\r\n', '\n')
const rows = []
const paths = new Set()
const photos = []
for (const line of md.split('\n')) {
  if (!line.startsWith('| `#')) continue
  const route = line.split('`')[1]
  const images = Array.from(line.matchAll(/\(preview\/([a-zA-Z0-9._-]+\.jpg)\)/g), (m) => m[1])
  if (!route || paths.has(route) || images.length !== 2)
    throw Error('Check the route and screenshot names in ' + line)
  paths.add(route)
  for (const name of images) {
    if (!(await stat(join(screens, 'preview', name))).isFile()) throw Error('Missing screenshot ' + name)
    photos.push(name)
  }
  rows.push(['OpenHeyGen', route, ...images.map((n) => 'preview/' + n)])
}
if (!rows.length || new Set(photos).size !== rows.length * 2)
  throw Error('Expected a distinct pair of images for each route.')
const data = 'globalThis.screenGuide = ' + JSON.stringify(rows, null, 2) + '\n'
const manifest = join(screens, 'guide-data.js')
if (process.argv.includes('--site')) {
  if ((await readFile(manifest, 'utf8')).replaceAll('\r\n', '\n') !== data)
    throw Error('Refresh the gallery with node docs/build-screen-guide.mjs')
  const dist = join(docs, '..', 'apps/web/dist')
  await stat(join(dist, 'index.html'))
  const target = join(dist, 'screen-guide')
  await mkdir(join(target, 'preview'), { recursive: true })
  for (const name of ['guide.html', 'guide-data.js', 'guide.css', 'guide.js']) {
    await copyFile(join(screens, name), join(target, name === 'guide.html' ? 'index.html' : name))
  }
  for (const name of photos)
    await copyFile(join(screens, 'preview', name), join(target, 'preview', name))
} else await writeFile(manifest, data)
console.log('OpenHeyGen screen guide · ' + rows.length + ' routes · ' + photos.length + ' pictures')
