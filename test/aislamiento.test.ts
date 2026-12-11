import { beforeEach, describe, expect, it } from 'vitest';
import { comoAppSinInquilino, comoInquilino } from '../src/base';
import { escenario, type Escenario } from './semilla';

let e: Escenario;
beforeEach(async () => {
  e = await escenario();
});

const nombres = (rows: { nombre: string }[]) => rows.map((r) => r.nombre);

describe('aislamiento entre inquilinos', () => {
  it('cada inquilino ve sólo sus productos, aunque la consulta no filtre', async () => {
    const vistos = await comoInquilino(e.db, e.a, async (tx) => (await tx.query<{ nombre: string }>('select nombre from productos')).rows);
    expect(nombres(vistos)).toEqual(['Alfajor']);
  });

  it('sin inquilino definido no se ve nada (falla cerrado)', async () => {
    const n = await comoAppSinInquilino(e.db, async (tx) => (await tx.query('select * from productos')).rows.length);
    expect(n).toBe(0);
  });

  it('no puede insertar a nombre de otro inquilino', async () => {
    await expect(
      comoInquilino(e.db, e.a, (tx) =>
        tx.query(`insert into productos (inquilino_id, nombre, precio_centavos) values ($1, 'Intruso', 1)`, [e.b]),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('si no manda inquilino_id, el producto queda a su nombre', async () => {
    const dueno = await comoInquilino(e.db, e.a, async (tx) =>
      (await tx.query<{ inquilino_id: string }>(`insert into productos (nombre, precio_centavos) values ('Chicle', 50) returning inquilino_id`)).rows[0].inquilino_id,
    );
    expect(dueno).toBe(e.a);
  });

  it('no puede pasarle un producto propio a otro inquilino', async () => {
    await expect(
      comoInquilino(e.db, e.a, (tx) => tx.query(`update productos set inquilino_id = $1 where id = $2`, [e.b, e.productoA])),
    ).rejects.toThrow(/row-level security/);
  });

  it('no puede modificar ni borrar lo ajeno: la fila no existe para él', async () => {
    const r = await comoInquilino(e.db, e.a, async (tx) => {
      const u = await tx.query(`update productos set precio_centavos = 1 where id = $1`, [e.productoB]);
      const d = await tx.query(`delete from productos where id = $1`, [e.productoB]);
      return [u.affectedRows, d.affectedRows];
    });
    expect(r).toEqual([0, 0]);
    const intacto = await e.db.query<{ precio_centavos: number }>(`select precio_centavos from productos where id = $1`, [e.productoB]);
    expect(intacto.rows[0].precio_centavos).toBe(1000);
  });

  it('no puede crear un pedido sobre el producto de otro inquilino', async () => {
    await expect(
      comoInquilino(e.db, e.a, (tx) => tx.query(`insert into pedidos (producto_id, cantidad) values ($1, 1)`, [e.productoB])),
    ).rejects.toThrow(/foreign key/);
  });

  it('sí puede crear un pedido sobre su propio producto', async () => {
    const n = await comoInquilino(e.db, e.a, async (tx) => {
      await tx.query(`insert into pedidos (producto_id, cantidad) values ($1, 2)`, [e.productoA]);
      return (await tx.query('select * from pedidos')).rows.length;
    });
    expect(n).toBe(1);
  });

  it('el inquilino no se filtra a la transacción siguiente', async () => {
    await comoInquilino(e.db, e.a, (tx) => tx.query('select 1'));
    const n = await comoAppSinInquilino(e.db, async (tx) => (await tx.query('select * from productos')).rows.length);
    expect(n).toBe(0);
  });

  it('la API de un inquilino no puede leer las licencias', async () => {
    await expect(comoInquilino(e.db, e.a, (tx) => tx.query('select * from licencias'))).rejects.toThrow(/permission denied/);
  });

  it('rechaza un inquilino que no es un uuid antes de tocar la base', async () => {
    await expect(comoInquilino(e.db, "x' or '1'='1", (tx) => tx.query('select 1'))).rejects.toThrow('inquilino inválido');
  });
});
