import { SignJWT } from 'jose';
import { beforeEach, describe, expect, it } from 'vitest';
import { emitirLicencia, validarLicencia } from '../src/licencias';
import { escenario, type Escenario } from './semilla';

const SECRETO = 'secreto-solo-para-pruebas';
let e: Escenario;
let token: string;

beforeEach(async () => {
  e = await escenario();
  token = await emitirLicencia(e.db, SECRETO, { inquilinoId: e.a, dominio: 'kiosco-a.example.com' });
});

const validar = (t: string, origen = 'https://kiosco-a.example.com') => validarLicencia(e.db, SECRETO, t, origen);

describe('licencias', () => {
  it('vale para su dominio', async () => {
    expect(await validar(token)).toEqual({ valida: true, inquilinoId: e.a });
  });

  it('no vale desde otro dominio', async () => {
    expect(await validar(token, 'https://copia-trucha.example.com')).toEqual({ valida: false, motivo: 'DOMINIO_NO_AUTORIZADO' });
  });

  it('un origen que no es una URL se rechaza', async () => {
    expect(await validar(token, 'no es una url')).toEqual({ valida: false, motivo: 'DOMINIO_NO_AUTORIZADO' });
  });

  it('un token firmado con otro secreto se rechaza', async () => {
    const falso = await emitirLicencia(e.db, 'otro-secreto', { inquilinoId: e.a, dominio: 'kiosco-a.example.com' });
    expect(await validar(falso)).toEqual({ valida: false, motivo: 'FIRMA_INVALIDA' });
  });

  it('un token alterado se rechaza', async () => {
    // Mismo encabezado y misma firma, pero el contenido dice que es del inquilino B.
    const [encabezado, , firma] = token.split('.');
    const otroContenido = Buffer.from(JSON.stringify({ tipo: 'licencia', sub: e.b, jti: 'x' })).toString('base64url');
    expect(await validar([encabezado, otroContenido, firma].join('.'))).toEqual({ valida: false, motivo: 'FIRMA_INVALIDA' });
  });

  it('un token con firma buena pero que no emitimos se rechaza', async () => {
    const huerfano = await new SignJWT({ tipo: 'licencia' })
      .setProtectedHeader({ alg: 'HS256' })
      .setJti('00000000-0000-4000-8000-000000000000')
      .sign(new TextEncoder().encode(SECRETO));
    expect(await validar(huerfano)).toEqual({ valida: false, motivo: 'NO_EXISTE' });
  });

  it('revocar corta en el momento, con el mismo token', async () => {
    await e.db.query(`update licencias set revocada = true where inquilino_id = $1`, [e.a]);
    expect(await validar(token)).toEqual({ valida: false, motivo: 'REVOCADA' });
  });

  it('suspender al inquilino corta, y reactivarlo lo devuelve', async () => {
    await e.db.query(`update inquilinos set estado = 'suspendido' where id = $1`, [e.a]);
    expect(await validar(token)).toEqual({ valida: false, motivo: 'INQUILINO_SUSPENDIDO' });
    await e.db.query(`update inquilinos set estado = 'activo' where id = $1`, [e.a]);
    expect(await validar(token)).toEqual({ valida: true, inquilinoId: e.a });
  });
});
