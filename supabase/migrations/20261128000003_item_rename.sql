-- Renaming an item on a shopping list also relinks it to the matching food
-- (for unit conversions and merging), so members may update food_id too.
grant update (food_id) on public.shopping_list_items to authenticated;
