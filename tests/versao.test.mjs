import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// Cache do GitHub Pages: todo módulo importado precisa da mesma versão do app.js em index.html,
// senão um celular pode juntar app.js novo com logica.js/api.js antigos.
test('imports relativos dos módulos usam a versão de index.html', () => {
  const v = readFileSync('index.html', 'utf8').match(/app\/app\.js\?v=(\d+)/)[1];
  for (const f of readdirSync('app').filter(f => f.endsWith('.js'))) {
    for (const [, alvo] of readFileSync(`app/${f}`, 'utf8').matchAll(/from '(\.\/[^']+)'/g)) {
      assert.match(alvo, new RegExp(`\\?v=${v}$`), `app/${f} importa ${alvo} sem ?v=${v}`);
    }
  }
});
