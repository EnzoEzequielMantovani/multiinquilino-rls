// Prueba de las pruebas: rompe el aislamiento de a una cosa por vez y corre aislamiento.test.ts.
// Cada rotura tiene que dejar al menos una prueba en rojo; si alguna pasa en verde, esa prueba
// no está cuidando lo que dice cuidar. Restaura los archivos originales siempre.
//
//   npm run test:romper
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const VITEST = join(RAIZ, 'node_modules', 'vitest', 'vitest.mjs');
const POLITICA = 'for all to app\n  using (inquilino_id = inquilino_actual())\n  with check (inquilino_id = inquilino_actual());\n\ncreate policy pedidos';

const roturas = [
  ['política de productos abierta', 'sql/001_esquema.sql', POLITICA, POLITICA.replace(/\(inquilino_id = inquilino_actual\(\)\)/g, '(true)')],
  ['lectura abierta, escritura cuidada', 'sql/001_esquema.sql', POLITICA, POLITICA.replace('using (inquilino_id = inquilino_actual())', 'using (true)')],
  ['clave foránea simple en pedidos', 'sql/001_esquema.sql', 'foreign key (producto_id, inquilino_id) references productos (id, inquilino_id)', 'foreign key (producto_id) references productos (id)'],
  ['la API puede leer licencias', 'sql/001_esquema.sql', 'grant execute on function inquilino_actual() to app;', 'grant execute on function inquilino_actual() to app;\ngrant select on licencias to app;'],
  ['inquilino fijado para la sesión y no para la transacción', 'src/base.ts', "set_config('app.inquilino_id', $1, true)", "set_config('app.inquilino_id', $1, false)"],
];

let sinDetectar = 0;
for (const [nombre, archivo, de, a] of roturas) {
  const ruta = join(RAIZ, archivo);
  const original = readFileSync(ruta, 'utf8');
  const texto = original.replace(/\r\n/g, '\n');
  if (!texto.includes(de)) throw new Error(`No encontré el texto a romper para: ${nombre}`);
  try {
    writeFileSync(ruta, texto.replace(de, a));
    const r = spawnSync(process.execPath, [VITEST, 'run', 'test/aislamiento.test.ts'], { cwd: RAIZ, encoding: 'utf8' });
    const detectada = r.status !== 0;
    if (!detectada) sinDetectar++;
    console.log(`${detectada ? 'DETECTADA ' : 'NO DETECTADA'}  ${nombre}`);
  } finally {
    writeFileSync(ruta, original);
  }
}
console.log(sinDetectar ? `\n${sinDetectar} rotura(s) sin detectar.` : '\nTodas las roturas dejaron pruebas en rojo.');
process.exit(sinDetectar ? 1 : 0);
