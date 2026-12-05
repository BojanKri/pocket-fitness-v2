// Kopira pdfmake (PDF napretka) iz node_modules u public/vendor – Angular ne prima assets van apps/web,
// a ovako se biblioteka učitava tek na zahtev i ne ulazi u prefetch service worker-a (/*.js).
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pkg = dirname(require.resolve('pdfmake/package.json'));
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'vendor', 'pdfmake');
mkdirSync(join(out, 'fonts'), { recursive: true });
copyFileSync(join(pkg, 'build', 'pdfmake.min.js'), join(out, 'pdfmake.min.js'));
for (const f of ['Roboto-Regular.ttf', 'Roboto-Medium.ttf'])
  copyFileSync(join(pkg, 'fonts', 'Roboto', f), join(out, 'fonts', f));
