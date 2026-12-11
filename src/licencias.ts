import { randomUUID } from 'node:crypto';
import type { PGlite } from '@electric-sql/pglite';
import { SignJWT, jwtVerify } from 'jose';

export type Rechazo =
  | 'FIRMA_INVALIDA'
  | 'NO_EXISTE'
  | 'REVOCADA'
  | 'INQUILINO_SUSPENDIDO'
  | 'DOMINIO_NO_AUTORIZADO';

export type Resultado = { valida: true; inquilinoId: string } | { valida: false; motivo: Rechazo };

const clave = (secreto: string) => new TextEncoder().encode(secreto);

/**
 * Emite la licencia de un inquilino para un dominio. Corre del lado del servidor, con el rol
 * dueño de la base (la API de un inquilino no puede escribir en `licencias`).
 */
export async function emitirLicencia(
  db: PGlite,
  secreto: string,
  { inquilinoId, dominio }: { inquilinoId: string; dominio: string },
): Promise<string> {
  const jti = randomUUID();
  await db.query(`insert into licencias (jti, inquilino_id, dominio) values ($1, $2, $3)`, [
    jti,
    inquilinoId,
    dominio.toLowerCase(),
  ]);
  return new SignJWT({ tipo: 'licencia' })
    .setProtectedHeader({ alg: 'HS256' })
    .setJti(jti)
    .setSubject(inquilinoId)
    .setIssuedAt()
    .sign(clave(secreto));
}

/**
 * Valida una licencia contra el origen que la presenta.
 *
 * La firma prueba que el token lo emitimos nosotros; el estado (revocada, inquilino suspendido,
 * dominio) se lee de la base en cada validación. Por eso el token puede durar mucho sin que eso
 * impida cortar el servicio en el momento.
 */
export async function validarLicencia(
  db: PGlite,
  secreto: string,
  token: string,
  origen: string,
): Promise<Resultado> {
  let jti: string | undefined;
  try {
    const { payload } = await jwtVerify(token, clave(secreto), { algorithms: ['HS256'] });
    if (payload.tipo !== 'licencia') return { valida: false, motivo: 'FIRMA_INVALIDA' };
    jti = payload.jti;
  } catch {
    return { valida: false, motivo: 'FIRMA_INVALIDA' };
  }
  if (!jti) return { valida: false, motivo: 'FIRMA_INVALIDA' };

  const { rows } = await db.query<{ inquilino_id: string; dominio: string; revocada: boolean; estado: string }>(
    `select l.inquilino_id, l.dominio, l.revocada, i.estado
       from licencias l join inquilinos i on i.id = l.inquilino_id
      where l.jti = $1`,
    [jti],
  );
  const lic = rows[0];
  if (!lic) return { valida: false, motivo: 'NO_EXISTE' };
  if (lic.revocada) return { valida: false, motivo: 'REVOCADA' };
  if (lic.estado !== 'activo') return { valida: false, motivo: 'INQUILINO_SUSPENDIDO' };

  let host: string;
  try {
    host = new URL(origen).hostname.toLowerCase();
  } catch {
    return { valida: false, motivo: 'DOMINIO_NO_AUTORIZADO' };
  }
  if (host !== lic.dominio) return { valida: false, motivo: 'DOMINIO_NO_AUTORIZADO' };

  return { valida: true, inquilinoId: lic.inquilino_id };
}
