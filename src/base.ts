import { readFileSync } from 'node:fs';
import { PGlite, type Transaction } from '@electric-sql/pglite';

const ESQUEMA = new URL('../sql/001_esquema.sql', import.meta.url);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Postgres en memoria (PGlite) con el esquema aplicado. No sale a la red. */
export async function crearBase(): Promise<PGlite> {
  const db = new PGlite();
  // Saltos de línea de Unix: con un checkout en Windows el archivo puede venir con CRLF.
  await db.exec(readFileSync(ESQUEMA, 'utf8').replace(/\r\n/g, '\n'));
  return db;
}

/**
 * Corre `fn` en una transacción como el rol `app` y con el inquilino fijado.
 *
 * `set_config(..., true)` y `set local role` duran sólo hasta el fin de la transacción. Con un
 * pool de conexiones esto es lo que importa: si se fijaran a nivel de sesión, la próxima
 * consulta que tome esa conexión heredaría el inquilino anterior.
 */
export async function comoInquilino<T>(
  db: PGlite,
  inquilinoId: string,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  if (!UUID.test(inquilinoId)) throw new Error('inquilino inválido');
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('app.inquilino_id', $1, true)`, [inquilinoId]);
    await tx.exec('set local role app');
    return fn(tx);
  });
}

/** Como `comoInquilino`, pero sin fijar inquilino: sirve para probar que falla cerrado. */
export async function comoAppSinInquilino<T>(db: PGlite, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec('set local role app');
    return fn(tx);
  });
}
