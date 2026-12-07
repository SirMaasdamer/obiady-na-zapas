-- E-paragon Biedronki w formacie JSON (dokładne dane, bez odczytu obrazka).
alter table public.receipt_inbox drop constraint receipt_inbox_kind_check;
alter table public.receipt_inbox add constraint receipt_inbox_kind_check check (kind in ('pdf', 'image', 'json'));
alter table public.receipt_inbox drop constraint receipt_inbox_mime_check;
alter table public.receipt_inbox add constraint receipt_inbox_mime_check check (mime ~ '^(application/pdf|application/json|image/(jpeg|png|heic|heif|webp))$');
