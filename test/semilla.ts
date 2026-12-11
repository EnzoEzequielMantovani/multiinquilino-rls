import type { PGlite } from '@electric-sql/pglite';
import { crearBase } from '../src/base';

export type Escenario = {
  db: PGlite;
  a: string; // inquilino A
  b: string; // inquilino B
  productoA: string;
  productoB: string;
};

/** Dos negocios en la misma base, con un producto cada uno. Se carga como dueño de la base. */
export async function escenario(): Promise<Escenario> {
  const db = await crearBase();
  const ins = async (nombre: string) =>
    (await db.query<{ id: string }>(`insert into inquilinos (nombre) values ($1) returning id`, [nombre])).rows[0].id;
  const a = await ins('Kiosco A');
  const b = await ins('Concesionaria B');
  const prod = async (inq: string, nombre: string) =>
    (
      await db.query<{ id: string }>(
        `insert into productos (inquilino_id, nombre, precio_centavos) values ($1, $2, 1000) returning id`,
        [inq, nombre],
      )
    ).rows[0].id;
  return { db, a, b, productoA: await prod(a, 'Alfajor'), productoB: await prod(b, 'Auto usado') };
}
