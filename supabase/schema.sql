-- Alter Ego: guest list and identity chain.
--
-- Tables live in a private schema the public API cannot reach. Guests only ever
-- talk to the three functions at the bottom, which never reveal who became whom.
--
-- The chain: everyone who RSVPs is handed another guest to become, and an alter
-- ego never changes once seen (unless the host removes a guest). So the first
-- few guests wait, which keeps a pool of unclaimed people for later guests to
-- draw from at random; when RSVPs close the early birds are matched to whoever
-- is still unclaimed, which closes the loop. Anyone later becomes a "double".

create schema if not exists alterego;

create table if not exists alterego.guests (
  id bigint generated always as identity primary key,
  name text not null,
  token text not null unique,
  at timestamptz not null default now(),
  target bigint,
  late boolean not null default false,
  changed boolean not null default false
);

create table if not exists alterego.meta (
  id int primary key default 1 check (id = 1),
  closed boolean not null default false,
  closed_at timestamptz,
  closes_at timestamptz not null default '2026-12-06T10:00:00+05:30',
  seeds int not null default 3,
  admin_key_hash text
);
insert into alterego.meta (id) values (1) on conflict do nothing;

alter table alterego.guests enable row level security;
alter table alterego.meta enable row level security;

-- A guest other than p_self with the fewest people already coming as them.
create or replace function alterego.least_claimed(p_self bigint) returns bigint
language sql set search_path = '' as $$
  select g.id from alterego.guests g
  where g.id <> coalesce(p_self, -1)
  order by (select count(*) from alterego.guests x where x.target = g.id), random()
  limit 1;
$$;

create or replace function alterego.close_chain() returns void
language plpgsql set search_path = '' as $$
declare
  w bigint[]; u bigint[]; ok boolean := false; i int; tries int := 0; r record;
begin
  if (select closed from alterego.meta where id = 1) then return; end if;
  select array_agg(id order by id) into w from alterego.guests where target is null;
  select array_agg(g.id) into u from alterego.guests g
    where not g.late and not exists (select 1 from alterego.guests x where x.target = g.id);
  if w is not null and u is not null and cardinality(w) = cardinality(u) then
    loop
      tries := tries + 1;
      select array_agg(x order by random()) into u from unnest(u) as x;
      ok := true;
      for i in 1..cardinality(w) loop
        if w[i] = u[i] then ok := false; end if;
      end loop;
      exit when ok or tries > 500;
    end loop;
    if ok then
      for i in 1..cardinality(w) loop
        update alterego.guests set target = u[i] where id = w[i];
      end loop;
    end if;
  end if;
  -- Safety net: nobody is left without an alter ego if there is anyone else to be.
  for r in select id from alterego.guests where target is null order by id loop
    update alterego.guests set target = alterego.least_claimed(r.id) where id = r.id;
  end loop;
  update alterego.meta set closed = true, closed_at = now() where id = 1;
end;
$$;

-- RSVPs close on their own at the deadline.
create or replace function alterego.tick() returns void
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from alterego.meta where id = 1 and not closed and now() >= closes_at) then
    perform pg_advisory_xact_lock(7706);
    perform alterego.close_chain();
  end if;
end;
$$;

-- What a guest may see: who is coming, and only their own alter ego.
create or replace function alterego.view_for(p_token text) returns jsonb
language sql set search_path = '' as $$
  select jsonb_build_object(
    'count', (select count(*) from alterego.guests),
    'names', coalesce((select jsonb_agg(name order by lower(name)) from alterego.guests), '[]'::jsonb),
    'closed', m.closed,
    'closesAt', m.closes_at,
    'me', (
      select jsonb_build_object(
        'name', g.name,
        'status', case when g.target is not null then 'assigned' when m.closed then 'solo' else 'waiting' end,
        'alterEgo', (select t.name from alterego.guests t where t.id = g.target),
        'late', g.late,
        'changed', g.changed)
      from alterego.guests g where g.token = p_token)
  )
  from alterego.meta m where m.id = 1;
$$;

create or replace function alterego.admin_view() returns jsonb
language sql set search_path = '' as $$
  select jsonb_build_object(
    'closed', m.closed,
    'closesAt', m.closes_at,
    'guests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id, 'name', g.name, 'late', g.late, 'changed', g.changed,
        'alterEgo', (select t.name from alterego.guests t where t.id = g.target)) order by g.id)
      from alterego.guests g), '[]'::jsonb)
  )
  from alterego.meta m where m.id = 1;
$$;

-- ---------- Public API ----------

create or replace function public.ae_state(p_token text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform alterego.tick();
  return alterego.view_for(p_token);
end;
$$;

create or replace function public.ae_rsvp(p_name text, p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_closed boolean; v_seeds int; v_target bigint; v_late boolean := false; v_pool bigint[];
begin
  if p_token is null or char_length(p_token) < 16 or char_length(p_token) > 80 then
    return jsonb_build_object('error', 'token');
  end if;
  perform pg_advisory_xact_lock(7706);
  perform alterego.tick();
  if exists (select 1 from alterego.guests where token = p_token) then
    return alterego.view_for(p_token);
  end if;
  if v_name = '' or char_length(v_name) > 24 then return jsonb_build_object('error', 'name'); end if;
  if exists (select 1 from alterego.guests where lower(name) = lower(v_name)) then
    return jsonb_build_object('error', 'taken');
  end if;
  if (select count(*) from alterego.guests) >= 80 then return jsonb_build_object('error', 'full'); end if;

  select closed, seeds into v_closed, v_seeds from alterego.meta where id = 1;
  if v_closed then
    v_late := true;
    v_target := alterego.least_claimed(null);
  else
    select array_agg(g.id) into v_pool from alterego.guests g
      where not g.late and not exists (select 1 from alterego.guests x where x.target = g.id);
    if coalesce(cardinality(v_pool), 0) >= v_seeds then
      v_target := v_pool[1 + floor(random() * cardinality(v_pool))::int];
    end if;
  end if;

  insert into alterego.guests (name, token, target, late) values (v_name, p_token, v_target, v_late);
  return alterego.view_for(p_token);
end;
$$;

-- Host only: 'view', 'close', 'remove' (with p_id) or 'reset'.
create or replace function public.ae_admin(p_key text, p_action text default 'view', p_id bigint default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_hash text; v_closed boolean; gone record; a record; h record; nxt bigint;
  affected text[] := '{}'; note jsonb := null;
begin
  select admin_key_hash, closed into v_hash, v_closed from alterego.meta where id = 1;
  if v_hash is null or p_key is null or encode(sha256(convert_to(p_key, 'UTF8')), 'hex') <> v_hash then
    return jsonb_build_object('error', 'key');
  end if;
  perform pg_advisory_xact_lock(7706);

  if p_action = 'close' then
    perform alterego.close_chain();
  elsif p_action = 'reset' then
    delete from alterego.guests where true;
    update alterego.meta set closed = false, closed_at = null where id = 1;
  elsif p_action = 'remove' then
    select * into gone from alterego.guests where id = p_id;
    if found then
      delete from alterego.guests where id = gone.id;
      -- Whoever was coming as them inherits their alter ego.
      for a in select * from alterego.guests where target = gone.id order by id loop
        nxt := case when gone.target is not null and gone.target <> a.id then gone.target else null end;
        if nxt is null and v_closed then
          -- The two were each other's alter egos: splice the survivor into another part of the chain.
          select id, name, target into h from alterego.guests
            where id <> a.id and not late and target is not null and target <> gone.id
            order by random() limit 1;
          if found then
            nxt := h.target;
            update alterego.guests set target = a.id, changed = true where id = h.id;
            affected := affected || h.name;
          else
            nxt := alterego.least_claimed(a.id);
          end if;
        end if;
        update alterego.guests set target = nxt, changed = true where id = a.id;
        affected := affected || a.name;
      end loop;
      note := jsonb_build_object('ok', true, 'removed', gone.name, 'affected', to_jsonb(affected));
    end if;
  elsif p_action <> 'view' then
    return jsonb_build_object('error', 'action');
  end if;

  return alterego.admin_view() || jsonb_build_object('note', note);
end;
$$;

revoke all on schema alterego from public, anon, authenticated;
revoke all on all tables in schema alterego from public, anon, authenticated;
revoke execute on all functions in schema alterego from public, anon, authenticated;
revoke execute on function public.ae_state(text), public.ae_rsvp(text, text), public.ae_admin(text, text, bigint) from public;
grant execute on function public.ae_state(text), public.ae_rsvp(text, text), public.ae_admin(text, text, bigint) to anon, authenticated;
