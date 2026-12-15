// Vite already inlines the fonts, firmware, WebAssembly and worker. Inline the
// two remaining entry points for a file:// build with no origin or fetch needs.
import { readFileSync, writeFileSync } from 'node:fs'
const read = (file) => readFileSync('dist/' + file, 'utf8')
const html = read('index.html')
  .replace(
    /<script type="module"[^>]+src="\/pixeltrace\/(assets\/[^"]+)"[^>]*><\/script>/g,
    (_, src) => '<script type="module">' + read(src).replaceAll('</script', '<\\/script') + '</script>',
  )
  .replace(
    /<link rel="stylesheet"[^>]+href="\/pixeltrace\/(assets\/[^"]+)"[^>]*>/g,
    (_, href) => '<style>' + read(href) + '</style>',
  )
if (
  /\b(?:src|href)="\/(?:pixeltrace\/)?assets\//.test(html) ||
  !html.includes('<style>') ||
  html.length < 100000
) {
  throw new Error('Unresolved entry assets')
}
const bundled = [
  '@fontsource-variable/inter',
  '@fontsource-variable/jetbrains-mono',
  'lucide-react',
  'react',
  'react-dom',
  'scheduler',
]
const notices = bundled
  .map((pkg) => pkg + '\n' + readFileSync('node_modules/' + pkg + '/LICENSE', 'utf8'))
  .join('\n\n')
const licenses =
  '<script type="text/plain" id="third-party-notices">' +
  notices.replaceAll('</script', '<\\/script') +
  '</script>'
writeFileSync(
  'dist/PixelTrace.html',
  html.replace('</body>', () => licenses + '</body>'),
)
writeFileSync('dist/notices.txt', notices)
