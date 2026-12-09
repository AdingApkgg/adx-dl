CREATE OR REPLACE FUNCTION public.adxc_summary_valid(s jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE d jsonb; a jsonb; seen integer[]:='{}'; n integer;
BEGIN
 IF (public.adxc_keys(s,ARRAY['title','artist','maidataMd5Base64','difficulties','warnings','audio','hasCover']) AND public.adxc_jstr(s->'title',120) AND public.adxc_jstr(s->'artist',120) AND (s->>'maidataMd5Base64')~'^[A-Za-z0-9+/]{22}==$' AND jsonb_typeof(s->'hasCover')='boolean' AND jsonb_typeof(s->'difficulties')='array' AND jsonb_typeof(s->'warnings')='array') IS NOT TRUE THEN RETURN false; END IF;
 IF jsonb_array_length(s->'difficulties') NOT BETWEEN 1 AND 7 OR jsonb_array_length(s->'warnings')>64 THEN RETURN false; END IF;
 FOR d IN SELECT * FROM jsonb_array_elements(s->'difficulties') LOOP
  IF (public.adxc_keys(d,ARRAY['difficulty','level','designer','noteCount','durationMs','previewSupported']) AND public.adxc_jint(d->'difficulty',1,7) AND (d->'level'='null'::jsonb OR public.adxc_jstr(d->'level',120)) AND (NOT d?'designer' OR public.adxc_jstr(d->'designer',240)) AND (d->'noteCount'='null'::jsonb OR public.adxc_jint(d->'noteCount',0,100000)) AND (d->'durationMs'='null'::jsonb OR public.adxc_jint(d->'durationMs',0,3600000)) AND jsonb_typeof(d->'previewSupported')='boolean') IS NOT TRUE THEN RETURN false; END IF;
  n:=(d->>'difficulty')::integer; IF n=ANY(seen) THEN RETURN false; END IF; seen:=array_append(seen,n);
  IF d->>'previewSupported'='true' AND (d->'noteCount'='null'::jsonb OR d->'durationMs'='null'::jsonb) THEN RETURN false; END IF;
 END LOOP;
 FOR d IN SELECT * FROM jsonb_array_elements(s->'warnings') LOOP
  IF (public.adxc_keys(d,ARRAY['code','difficulty','line']) AND jsonb_typeof(d->'code')='string' AND (d->>'code')~'^[A-Z][A-Z0-9_]{0,63}$' AND (NOT d?'difficulty' OR public.adxc_jint(d->'difficulty',1,7)) AND (NOT d?'line' OR public.adxc_jint(d->'line',1,1048576))) IS NOT TRUE THEN RETURN false; END IF;
 END LOOP;
 a:=s->'audio';
 IF (a='null'::jsonb OR (public.adxc_keys(a,ARRAY['mime','size']) AND a->>'mime'=ANY(ARRAY['audio/mpeg','audio/ogg','audio/wav','audio/flac']) AND public.adxc_jint(a->'size',1,33554432))) IS NOT TRUE THEN RETURN false; END IF;
 RETURN true;
 EXCEPTION WHEN OTHERS THEN RETURN false;
END $$;
--> statement-breakpoint
-- Changing an immutable predicate helper does not update existing partial-index membership.
-- Rebuild in the migration transaction so the predicate and its index change together.
REINDEX INDEX public.derived_objects_public_chart_integrity_idx;
