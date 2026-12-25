/** Collects the licences of everything that ends up in the plugin. They ask to be passed on along with it. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const { packages } = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const FINE = ['MIT', 'OFL-1.1', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0'];
const parts = [];
for (const [path, p] of Object.entries(packages)) {
  // Types and build tools are not part of what is shipped.
  if (!path || p.dev || p.optional || /@types\/|csstype/.test(path)) continue;
  const name = path.replace(/^.*node_modules\//, '');
  if (!FINE.includes(p.license)) throw new Error(`${name} has the licence "${p.license}". Check whether it may be used before adding it.`);
  const file = ['LICENSE', 'LICENSE.md', 'license'].map((f) => `${path}/${f}`).find(existsSync);
  if (!file) throw new Error(`${name} comes without the text of its licence.`);
  parts.push(`${'='.repeat(78)}\n${name} ${p.version} (${p.license})\n${'='.repeat(78)}\n\n${readFileSync(file, 'utf8').trim()}\n`);
}
writeFileSync('public/licenses.txt', `This plugin contains the following work by others, under the licences below.\n\n${parts.join('\n\n')}`);
console.log(`licences of ${parts.length} packages`);
