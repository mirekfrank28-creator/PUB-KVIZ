# Mozkovna — obnova ze šifrované zálohy

Tento postup je určen pro vlastníka projektu. Záloha obsahuje citlivá osobní data. Nikdy ji neukládej do veřejného repozitáře ani neposílej nezašifrovanou.

## Co musí být připraveno

- Přístup k GitHub Actions artifactu `mozkovna-encrypted-backup-*`.
- Heslo `BACKUP_ENCRYPTION_PASSPHRASE` uložené bezpečně mimo GitHub.
- Cílový Supabase projekt, ideálně samostatný testovací projekt.
- PostgreSQL connection string cílového projektu.
- Cílový Supabase URL a service-role key.
- Dostatek prostoru pro databázi a Storage.

## 1. Stažení a dešifrování

Stáhni ZIP artifact z GitHub Actions, rozbal ho a ověř checksum:

```bash
sha256sum -c mozkovna-backup.tar.gz.enc.sha256
```

Dešifruj archiv (heslo zadej bezpečně, nepiš ho do shell historie):

```bash
openssl enc -d -aes-256-cbc -pbkdf2 \
  -in mozkovna-backup.tar.gz.enc \
  -out mozkovna-backup.tar.gz
tar -xzf mozkovna-backup.tar.gz
```

## 2. Obnova PostgreSQL části

Nejdřív obnovuj pouze do nového prázdného testovacího projektu, ne do produkce.

```bash
pg_restore --no-owner --no-acl --exit-on-error \
  --dbname="$TARGET_SUPABASE_DB_URL" \
  backup/public-database.dump
```

Poznámky:
- Dump obsahuje aplikační schéma `public` a jeho data.
- Supabase-managed schémata a interní systémové tabulky se záměrně nepřepisují.
- Cílový projekt musí mít odpovídající rozšíření, role a Supabase služby.
- Pokud se objeví chybějící rozšíření nebo závislosti, nejprve je vyřeš podle migračních souborů v `backup/migrations`; neprováděj slepé opakování nad produkcí.

## 3. Obnova Storage

Soubory jsou v `backup/storage/<bucket-id>/`. Obnov je do stejně pojmenovaných bucketů v cílovém projektu a zachovej relativní cesty. Ověř počty souborů a SHA-256 hodnoty v `backup/storage-manifest.json`.

Veřejné URL uložené v profilech mohou obsahovat původní projektovou doménu. Po obnově je nutné je přegenerovat nebo aktualizovat na URL cílového Storage.

## 4. Auth účty

`backup/auth-users.json` obsahuje záznamy vrácené Supabase Auth Admin API. Není zaručeno, že lze beze změny přenést všechny interní autentizační údaje a hesla. Pro testovací obnovu ověř počet účtů a jejich metadata. Pro skutečný přesun připrav řízenou migraci identit a případný reset hesel / nové potvrzení e-mailu.

Nikdy nevkládej Auth export přímo do veřejného GitHubu.

## 5. Funkční test po obnově

Ověř alespoň:
- registraci, potvrzení e-mailu, přihlášení a obnovu hesla;
- vytvoření profilu, změnu profilu a avatar;
- start, odpovědi a dokončení běžného kvízu;
- historii a detail výsledku;
- žebříčky a statistiky;
- vytvoření, přijetí, zrušení a vyhodnocení duelu;
- oblíbené hráče;
- push notifikace (pokud jsou nakonfigurované);
- RLS, oprávnění a veřejné RPC funkce.

## Důležité omezení

Automatický workflow kontroluje, že šifrovaný archiv jde dešifrovat, že tar soubor je čitelný a že PostgreSQL dump má validní katalog. To není ekvivalent plné obnovy. Plný restore test do odděleného Supabase projektu je samostatný provozní krok a nesmí být označen jako hotový, dokud skutečně neproběhne.