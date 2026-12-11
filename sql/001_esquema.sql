-- Esquema multiinquilino: varios negocios en una sola base, aislados por la base y no por la app.
--
-- La regla: la API se conecta con el rol `app`, que no tiene BYPASSRLS. Cada transacción declara
-- de qué inquilino es (`app.inquilino_id`) y las políticas filtran todo lo demás. Si el código de
-- la API se olvida un `where inquilino_id = ...`, la base igual no devuelve datos ajenos.

create table inquilinos (
  id     uuid primary key default gen_random_uuid(),
  nombre text not null,
  estado text not null default 'activo' check (estado in ('activo', 'suspendido'))
);

-- El inquilino de la transacción en curso. Sin definir devuelve null, y `x = null` nunca es
-- verdadero: una consulta sin inquilino no ve ninguna fila (falla cerrado).
create function inquilino_actual() returns uuid
language sql stable as $$
  select nullif(current_setting('app.inquilino_id', true), '')::uuid
$$;

create table productos (
  id              uuid primary key default gen_random_uuid(),
  inquilino_id    uuid not null default inquilino_actual() references inquilinos (id),
  nombre          text not null,
  precio_centavos integer not null check (precio_centavos >= 0),
  -- Para que un pedido sólo pueda apuntar a un producto de su mismo inquilino (ver pedidos).
  unique (id, inquilino_id)
);

create table pedidos (
  id           uuid primary key default gen_random_uuid(),
  inquilino_id uuid not null default inquilino_actual() references inquilinos (id),
  producto_id  uuid not null,
  cantidad     integer not null check (cantidad > 0),
  creado_en    timestamptz not null default now(),
  -- Clave foránea compuesta: el chequeo de una FK corre como dueño de la tabla y no pasa por RLS,
  -- así que una FK simple a productos(id) dejaría referenciar el producto de otro inquilino.
  foreign key (producto_id, inquilino_id) references productos (id, inquilino_id)
);

-- Licencias: el token sólo identifica (jti). El estado vive acá, así que revocar o suspender
-- tiene efecto en la próxima validación, sin esperar a que el token venza.
create table licencias (
  jti          uuid primary key,
  inquilino_id uuid not null references inquilinos (id),
  dominio      text not null,
  revocada     boolean not null default false,
  emitida_en   timestamptz not null default now()
);

-- El rol de la API. Sin login propio en este ejemplo: se entra con `set local role app`.
create role app nologin;
grant usage on schema public to app;
grant select on inquilinos to app;
grant select, insert, update, delete on productos, pedidos to app;
grant execute on function inquilino_actual() to app;
-- A `licencias` no se le da ningún permiso: la API de un inquilino no tiene por qué leerlas.

alter table inquilinos enable row level security;
alter table productos  enable row level security;
alter table pedidos    enable row level security;
-- FORCE: las políticas valen también para el dueño de la tabla, salvo superusuarios.
alter table inquilinos force row level security;
alter table productos  force row level security;
alter table pedidos    force row level security;

-- En una política `for all`, si no se escribe `with check`, Postgres usa la misma condición del
-- `using` para lo que se inserta o modifica. Se deja explícito para que se lea sin saberlo.
create policy inquilino_propio on inquilinos
  for select to app
  using (id = inquilino_actual());

create policy productos_del_inquilino on productos
  for all to app
  using (inquilino_id = inquilino_actual())
  with check (inquilino_id = inquilino_actual());

create policy pedidos_del_inquilino on pedidos
  for all to app
  using (inquilino_id = inquilino_actual())
  with check (inquilino_id = inquilino_actual());
