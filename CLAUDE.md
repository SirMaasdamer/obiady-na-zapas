# Domownik – zasady pracy nad aplikacją

## Ostatnie zmiany (komunikat dla użytkowników)
- Każda zmiana widoczna dla użytkowników (nowa funkcja, nowy ekran, zmiana działania, nowa ikona) dostaje wpis
  w `CHANGES` w `web/app.js` (sekcja „OSTATNIE ZMIANY”): `d` = data i godzina publikacji w czasie polskim
  (`RRRR-MM-DDTGG:MM`, nowsza niż poprzednie wpisy), krótki tytuł, jedno-dwa zdania opisu i `go` (ekran albo `@akcja`).
- Poprawki czysto techniczne (błędy wyglądu, wydajność, testy, skrypty) nie dostają wpisu.
- Komunikat pokazuje się sam przy pierwszym uruchomieniu po aktualizacji z wpisami nowszymi niż ostatnio widziane;
  lista w Więcej → Ostatnie zmiany pokazuje tylko ostatnie 7 dni.
- Przy każdej zmianie usuń z `CHANGES` wpisy starsze niż tydzień.

## Publikacja
- Testy przed commitem: `npm test` i `node scripts/test-aplikacji.mjs`.
- Po zmianie plików w `web/` podbij nazwę pamięci podręcznej w `web/sw.js` (`domownik-vN`).
- Migracje bazy zapisuj w `supabase/migrations/<wersja>_<nazwa>.sql` dokładnie tak, jak zostały zastosowane.

## Prywatność
- Repozytorium jest publiczne: żadnych kluczy domów, linków z zaproszeniami, danych z paragonów ani danych domów
  (także w testach i zaplanowanych zadaniach). Sekrety trzymamy w Vault bazy.
