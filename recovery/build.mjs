import { readFile, writeFile } from 'node:fs/promises';
import { build } from 'vite';

await build({ build: { minify: false } });
let html = await readFile('dist/index.html', 'utf8');
for (const [pattern, open, close] of [
  [/<script type="module"[^>]* src="(\/assets\/[^"/]+\.js)"><\/script>/, '<script type="module">', '</script>'],
  [/<link rel="stylesheet"[^>]* href="(\/assets\/[^"/]+\.css)">/, '<style>', '</style>'],
]) {
  const match = html.match(pattern);
  if (!match) throw new Error(`Missing build asset for ${open}`);
  const body = await readFile('dist' + match[1], 'utf8');
  if (body.toLowerCase().includes(close)) throw new Error(`Unexpected ${close} in build asset`);
  html = html.replace(match[0], () => `${open}\n${body}\n${close}`);
}
await writeFile(process.argv[2] ?? 'wembly-recovery.html', html);
