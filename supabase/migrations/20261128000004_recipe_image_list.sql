-- Several pictures per recipe, each with a placement and a format.
--
-- placement: 'cover' (above the title; also the list thumbnail; at most one per recipe),
--            'description' (beside the intro text), 'step' (under step number step_index,
--            0-based in display order), 'gallery' (after the steps).
-- format:    'whole' (uncropped), 'wide' (16:9 crop), 'square' (1:1 crop).
--
-- Steps are deleted and re-inserted on every save, so a picture points at a step by its
-- index, not its id. A picture whose step no longer exists is shown in the gallery.
--
-- The files stay in the recipe-images bucket as before ("<recipe_id>/<ts>.webp" plus
-- "-thumb"). A copy made with "Lag min versjon" points at the original's files.
-- recipes.image_path is superseded by this table and no longer read by the app.

create table public.recipe_images (
  id          uuid primary key default gen_random_uuid(),
  recipe_id   uuid not null references public.recipes(id) on delete cascade,
  path        text not null check (length(path) between 1 and 300),
  position    integer not null default 0,
  placement   text not null default 'gallery'
              check (placement in ('cover', 'description', 'step', 'gallery')),
  step_index  integer check (step_index >= 0),
  format      text not null default 'whole' check (format in ('whole', 'wide', 'square')),
  created_at  timestamptz not null default now(),
  check ((placement = 'step') = (step_index is not null))
);

create index recipe_images_recipe_id_idx on public.recipe_images (recipe_id, position);
create unique index recipe_images_one_cover on public.recipe_images (recipe_id) where placement = 'cover';

alter table public.recipe_images enable row level security;

-- Read: anyone signed in who can see the recipe (recipes RLS applies inside the subquery).
create policy "Read recipe_images with the recipe"
  on public.recipe_images for select to authenticated
  using (exists (select 1 from public.recipes r where r.id = recipe_id));

create policy "Edit recipe_images as recipe editor"
  on public.recipe_images for all to authenticated
  using (public.can_edit_recipe(recipe_id))
  with check (public.can_edit_recipe(recipe_id));

revoke all on public.recipe_images from anon;
revoke truncate on public.recipe_images from authenticated;

-- Existing pictures become the cover, shown whole.
insert into public.recipe_images (recipe_id, path, position, placement, format)
select id, image_path, 0, 'cover', 'whole'
from public.recipes
where image_path is not null;

-- "Lag min versjon" copies the picture rows too (same files).
create or replace function public.copy_recipe(source_id uuid)
returns uuid
language plpgsql
security invoker set search_path = ''
as $$
declare
  src      public.recipes;
  existing uuid;
  new_id   uuid;
  grp      public.ingredient_groups;
  new_grp  bigint;
begin
  if auth.uid() is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select * into src from public.recipes where id = source_id;
  if not found then
    raise exception 'recipe not found' using errcode = '42501';
  end if;
  if src.owner_id = auth.uid() then
    raise exception 'you already own this recipe';
  end if;

  select id into existing from public.recipes
  where parent_id = source_id and owner_id = auth.uid();
  if found then
    return existing;
  end if;

  insert into public.recipes (
    owner_id, parent_id, visibility, title, description, servings, servings_unit,
    prep_minutes, total_minutes, source_url, source_site, original_language,
    was_translated, tips, tags, import_raw_text, image_path, oven
  ) values (
    auth.uid(), src.id, 'private', src.title, src.description, src.servings, src.servings_unit,
    src.prep_minutes, src.total_minutes, src.source_url, src.source_site, src.original_language,
    src.was_translated, src.tips, src.tags, src.import_raw_text, src.image_path, src.oven
  )
  returning id into new_id;

  for grp in select * from public.ingredient_groups where recipe_id = source_id order by position
  loop
    insert into public.ingredient_groups (recipe_id, position, name)
    values (new_id, grp.position, grp.name)
    returning id into new_grp;

    insert into public.ingredients (
      group_id, position, amount, amount_max, unit, name, note, scalable,
      food_id, original_text, original_amount, original_unit, aisle
    )
    select new_grp, i.position, i.amount, i.amount_max, i.unit, i.name, i.note, i.scalable,
           i.food_id, i.original_text, i.original_amount, i.original_unit, i.aisle
    from public.ingredients i
    where i.group_id = grp.id;
  end loop;

  insert into public.steps (recipe_id, position, group_name, text)
  select new_id, s.position, s.group_name, s.text
  from public.steps s
  where s.recipe_id = source_id;

  insert into public.recipe_images (recipe_id, path, position, placement, step_index, format)
  select new_id, im.path, im.position, im.placement, im.step_index, im.format
  from public.recipe_images im
  where im.recipe_id = source_id;

  return new_id;
end;
$$;
