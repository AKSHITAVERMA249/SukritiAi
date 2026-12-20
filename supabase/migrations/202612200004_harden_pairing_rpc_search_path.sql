-- These SECURITY DEFINER functions fully qualify their application tables.
-- Keep only trusted built-in and extension schemas in their runtime search path.
alter function public.complete_elder_onboarding(jsonb, text, text)
  set search_path = pg_catalog, extensions;
alter function public.redeem_elder_pairing(text, text)
  set search_path = pg_catalog, extensions;
alter function public.get_elder_device_setup(text)
  set search_path = pg_catalog, extensions;
