# Multiinquilino con RLS y licencias revocables

Varios negocios comparten una misma base PostgreSQL y ninguno puede ver ni tocar los datos de otro,
**aunque el código de la API se olvide de filtrar**. Lo garantiza la base, con seguridad a nivel de
fila (RLS), y no la disciplina del programador.

Es una versión reducida y abierta del patrón que uso en producción en
[VANISUR](https://vanisur.com), donde los sitios de los clientes viven en una sola base de Supabase.
El código de VANISUR es privado; este repositorio muestra la idea con pruebas que cualquiera puede
correr.

```bash
npm install
npm test               # 21 pruebas contra un Postgres real en memoria (PGlite), sin instalar nada más
npm run test:romper    # rompe el aislamiento a propósito y comprueba que las pruebas lo detectan
npm run typecheck
```

## Qué hay

| Archivo | Qué hace |
|---|---|
| [`sql/001_esquema.sql`](sql/001_esquema.sql) | Tablas, rol de la API, políticas RLS y la clave foránea compuesta |
| [`src/base.ts`](src/base.ts) | `comoInquilino(db, id, fn)`: corre una transacción como el rol `app` y con el inquilino fijado |
| [`src/licencias.ts`](src/licencias.ts) | Emite y valida licencias JWT contra el dominio que las presenta |
| [`test/aislamiento.test.ts`](test/aislamiento.test.ts) | 11 ataques de un inquilino contra otro |
| [`test/licencias.test.ts`](test/licencias.test.ts) | Firma falsa, token alterado, revocación, suspensión, dominio ajeno |
| [`test/la-prueba-discrimina.test.ts`](test/la-prueba-discrimina.test.ts) | Apaga RLS y comprueba que la fuga aparece |
| [`scripts/romper-a-proposito.mjs`](scripts/romper-a-proposito.mjs) | Cinco roturas distintas; cada una tiene que dejar pruebas en rojo |

## Decisiones

**1. El aislamiento vive en la base.** La API se conecta con un rol sin `BYPASSRLS` y cada tabla
tiene `ENABLE` y `FORCE ROW LEVEL SECURITY`. Un `select * from productos` sin `where` devuelve sólo
las filas del inquilino de la transacción.

**2. Sin inquilino no se ve nada.** `inquilino_actual()` devuelve `null` si no se fijó, y
`inquilino_id = null` nunca es verdadero. Un error en la API da cero filas, no todas.

**3. El inquilino dura una transacción, no una conexión.** Se fija con
`set_config('app.inquilino_id', $1, true)` y `set local role app`. Con un pool de conexiones, fijarlo
para la sesión haría que la próxima consulta en esa conexión heredara el inquilino anterior. Hay una
prueba para eso, y una de las roturas de `test:romper` es justamente cambiar `true` por `false`.

**4. Clave foránea compuesta.** El chequeo de una clave foránea corre como dueño de la tabla y no
pasa por RLS. Con `foreign key (producto_id) references productos (id)`, el inquilino A podría crear un
pedido sobre el producto de B si conoce su id. Con `(producto_id, inquilino_id)` no puede.

**5. El token identifica; el estado está en la base.** La licencia es un JWT firmado (HS256) que lleva
sólo su `jti` y el inquilino. Si está revocada, si el inquilino está suspendido o si el dominio no
coincide se mira en la base en cada validación. Por eso se puede cortar un servicio en el momento sin
esperar a que el token venza, y reactivarlo sin emitir uno nuevo.

**6. Una prueba que no puede fallar no prueba nada.** `test:romper` cambia el esquema o el código de
cinco maneras (política abierta, lectura abierta con escritura cuidada, clave foránea simple, permiso
de más, inquilino de sesión) y exige que cada una deje al menos una prueba en rojo.

## Qué no incluye

Es un ejemplo, no un producto: no tiene servidor HTTP, ni límite de solicitudes, ni rotación de
secretos, ni migraciones versionadas. En VANISUR esas piezas existen (la validación de licencias,
por ejemplo, tiene límite por IP), pero acá sumarían código sin agregar nada a lo que se quiere
mostrar.

## Autor

Enzo Mantovani · desarrollador full stack · Buenos Aires
[LinkedIn](https://www.linkedin.com/in/enzo-mantovani5) · [vanisur.com](https://vanisur.com)
