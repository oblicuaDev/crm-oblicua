begin;

-- ─── Audios en las notas ──────────────────────────────────────────────────────
-- Las notas aceptan grabaciones (mp3, m4a, wav, ogg, opus, webm, aac) de hasta
-- 25 MB (26214400 bytes) para conservar la evidencia de conversaciones con los
-- clientes. Solo como adjunto de una nota (activity_id): la caja de adjuntos y los
-- campos de archivos siguen con los tipos y los 20 MB de siempre. La duración
-- (máximo 30 minutos) solo se puede leer en el navegador: la valida
-- src/lib/attachments.ts, que debe coincidir con estos límites.

update storage.buckets
set file_size_limit = 26214400,
  allowed_mime_types = allowed_mime_types || array['audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/ogg', 'audio/webm', 'audio/aac']
where id = 'record-attachments';

alter table public.attachments
  drop constraint attachments_file_name_check,
  drop constraint attachments_size_bytes_check,
  add constraint attachments_file_name_check check (length(btrim(file_name)) between 1 and 255
    and lower(file_name) ~ '\.(jpe?g|png|gif|webp|pdf|zip|docx?|xlsx?|pptx?|mp3|m4a|wav|ogg|opus|webm|aac)$'),
  add constraint attachments_size_bytes_check check (
    case when lower(file_name) ~ '\.(mp3|m4a|wav|ogg|opus|webm|aac)$'
      then activity_id is not null and size_bytes between 1 and 26214400
      else size_bytes between 1 and 20971520 end);

commit;
