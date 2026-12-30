// Evaluates app.js without a DOM (the final boot() call removed) and returns the named bindings.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

export function loadApp(names) {
  const source = readFileSync(new URL('../../public/app.js', import.meta.url), 'utf8')
    .replace(/^boot\(\);$/m, '');
  const context = vm.createContext({ window: {}, document: {}, Intl, console });
  return vm.runInContext(`${source}\n;({ ${names.join(', ')} })`, context);
}
