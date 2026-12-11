import { describe, expect, it } from 'vitest';
import { comoInquilino } from '../src/base';
import { escenario } from './semilla';

// Una prueba de aislamiento que pasa igual con la política apagada no prueba nada.
// Acá se apaga RLS a propósito y se mide que la fuga aparece: así se sabe que las pruebas de
// aislamiento.test.ts fallarían si alguien desactivara la protección.

async function filasAjenasVisibles(e: Awaited<ReturnType<typeof escenario>>) {
  return comoInquilino(e.db, e.a, async (tx) =>
    (await tx.query(`select * from productos where inquilino_id <> $1`, [e.a])).rows.length,
  );
}

describe('la prueba de aislamiento discrimina', () => {
  it('con RLS activo, A no ve filas de B', async () => {
    const e = await escenario();
    expect(await filasAjenasVisibles(e)).toBe(0);
  });

  it('con RLS apagado, la fuga aparece', async () => {
    const e = await escenario();
    await e.db.exec('alter table productos disable row level security');
    expect(await filasAjenasVisibles(e)).toBeGreaterThan(0);
  });
});
