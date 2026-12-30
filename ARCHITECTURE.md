# Mozkovna — technická architektura a plán přenositelnosti

Poslední kontrola: 30. 12. 2026  
Repozitář: https://github.com/mirekfrank28-creator/PUB-KVIZ  
Aktuální veřejná adresa: https://mozkovna.pages.dev

Tento dokument popisuje skutečný stav ověřený v repozitáři a odděluje jej od doporučení pro budoucnost. Není to tvrzení, že již existují neprovedené zálohy nebo migrace.

## 1. Cíle projektu

Mozkovna má zůstat:
- vlastnitelná a spravovatelná provozovatelem projektu;
- přenositelná mezi hostingy;
- schopná provozu s PostgreSQL databází mimo Supabase;
- připravená na vlastní doménu .cz;
- připravená na budoucí bezplatné i placené účty;
- zálohovatelná a obnovitelná bez závislosti na jediném poskytovateli.

Zásada: nepřidávat novou kritickou závislost bez zaznamenání její role, ceny, licence, exportních možností a alternativy.

## 2. Ověřený současný stack

### Frontend
- Statická webová aplikace: HTML, CSS a JavaScript.
- Hlavní soubory: index.html, app.js, style.css, styles.css, config.js.
- Aplikace se načítá v mobilním prohlížeči a nevyžaduje instalaci.
- Supabase JS klient v2 se načítá z jsDelivr CDN.
- Základní konfigurace Supabase je v config.js. V prohlížeči je pouze publishable/anon klíč; ten není tajný. Nikdy sem nepatří service_role ani sb_secret klíč.

### Hosting a build
- Aktuální veřejná adresa v README: https://mozkovna.pages.dev.
- V repozitáři je wrangler.jsonc s Cloudflare konfigurací a assets directory.
- Je zde také .github/workflows/pages.yml, který stále deklaruje GitHub Pages deployment.
- Skutečné nasazení domény mozkovna.pages.dev je Cloudflare Pages; workflow pages.yml je zastaralá nebo samostatná konfigurace a před produkčním vydáním se musí ověřit, zda se používá. Nesmí se bez kontroly odstranit, aby se nepřerušilo existující nasazení.
- Build používá scripts/build-landmark-assets.py a Pillow. Testovací skript: tests/smoke-check.js.

### Backend a databáze
- Supabase projekt poskytuje PostgreSQL, Auth, Storage a databázové RPC funkce.
- Aplikace používá Supabase JS přímo z prohlížeče.
- Databázové operace zahrnují tabulky, views a RPC funkce; herní pravidla a část ochrany proti podvádění jsou v SQL/PLpgSQL.
- SQL soubory a migrace jsou ve složce supabase/.
- Tabulky a RPC jsou chráněny pomocí Supabase Auth a PostgreSQL RLS / grantů; bezpečnost je nutné průběžně kontrolovat při každé migraci.

### Přihlášení
- Supabase Auth: anonymní přihlášení, e-mail/heslo, potvrzení e-mailu a obnova hesla.
- Aplikace ukládá klientskou relaci prostřednictvím Supabase klienta.
- Při přechodu na jiný Auth systém je nutné naplánovat migraci identit a hesel. Nelze předpokládat, že hashovaná hesla půjdou jednoduše přenést mezi poskytovateli.

### Soubory a avatary
- Profilové fotografie se ukládají do Supabase Storage bucketu avatars.
- V databázi se ukládají veřejné URL.
- Při migraci je nutné exportovat samotné soubory, zachovat vazbu user_id/cesta a aktualizovat URL i pravidla přístupu.

### Push notifikace
- Repozitář obsahuje supabase/functions/pubkviz-push/index.ts.
- Při migraci je třeba přenést Edge Function, její konfiguraci, tajné proměnné a push subscription data bezpečným způsobem.

## 3. Mapa závislostí

| Oblast | Současná služba / technologie | Možná náhrada |
|---|---|---|
| Webhosting | Cloudflare Pages | jiný statický hosting, vlastní webserver |
| Doména/DNS | zatím pages.dev; vlastní doména není potvrzena | libovolný registrátor a DNS |
| Databáze | Supabase PostgreSQL | vlastní PostgreSQL nebo jiný managed PostgreSQL |
| Auth | Supabase Auth | vlastní auth nebo jiný OIDC/Auth poskytovatel |
| Soubory | Supabase Storage | S3-kompatibilní storage nebo jiný objektový storage |
| JS klient | Supabase JS v2 přes jsDelivr | npm bundle / vlastní build pipeline |
| Push funkce | Supabase Edge Function | jiný serverless runtime nebo vlastní backend |
| Zdrojový kód | GitHub | Git, jiný Git hosting, vlastní server |
| CI/build | GitHub Actions workflow v repozitáři | jiný CI systém |

Náhrady jsou možnosti, nikoli již připravené nebo otestované migrace.

## 4. Pravidla přenositelnosti

1. Herní pravidla a validace, která chrání skóre, čas, odpovědi a duely, musí zůstat na serveru/databázi. Nesmí se přesunout pouze do klientského JavaScriptu.
2. Databázové změny se zapisují jako verzované SQL migrace v repozitáři.
3. Nezavádět proprietární databázové funkce bez dokumentované alternativy. Pokud jsou použity, popsat jejich náhradu.
4. Nezapisovat přímé URL poskytovatele do více míst, pokud lze použít centrální konfiguraci.
5. Postupně oddělit aplikační logiku od Supabase volání za rozhraní/repository moduly (např. auth, profiles, quizzes, duels, storage). Při současné přímé integraci v app.js se tato vrstva teprve musí vytvořit.
6. Všechny exporty musí být ve standardních formátech: PostgreSQL dump/SQL a soubory v běžných obrazových formátech.
7. Vlastní doména se registruje na účet provozovatele; DNS se nastaví nezávisle na hostingu.
8. Nezavádět placené funkce pouze klientským přepínačem. Premium entitlement musí být ověřován serverem/databází a platební webhook musí bezpečně potvrdit platbu.

## 5. Zálohování a obnova

### Co je v Git
- Zdrojové soubory aplikace.
- SQL soubory a migrace, které jsou skutečně commitnuté.
- Build/test skripty a workflow.
- Dokumentace.

### Co Git automaticky nezálohuje
- živé řádky databáze;
- Auth uživatele a jejich identity;
- soubory v Supabase Storage;
- push subscription endpoints a klíče;
- nastavení projektu, secrets, environment variables a DNS;
- externí účty a platební údaje.

### Automatizace připravená v GitHubu
- Workflow: `.github/workflows/backup.yml`.
- Exportní skript: `scripts/backup-supabase-assets.py`.
- Plán: denně ve 03:17 UTC a ruční spuštění přes GitHub Actions.
- Exportuje PostgreSQL schéma `public` včetně dat, uživatelské záznamy dostupné přes Supabase Auth Admin API a soubory ze všech Storage bucketů. Nejde o garantovaný přenos hesel nebo kompletního interního stavu Auth; při migraci může být nutné resetovat hesla.
- Vytvoří šifrovaný archiv AES-256-CBC/PBKDF2 a uloží ho jako GitHub Actions artifact na 30 dní. Jde o oddělenou kopii mimo Supabase, ale stále v GitHubu a ve stejném účtu; není to nezávislá dlouhodobá off-site záloha.
- Workflow nejprve ověřuje, že archiv jde dešifrovat a přečíst jako tar archiv.
- Workflow ještě není aktivně funkční, dokud vlastník repozitáře nenastaví požadované GitHub Actions secrets.
- Toto ověření archivu není plný test obnovy do Supabase. Plný restore test se musí provést v odděleném projektu; viz `BACKUP_RESTORE.md`.

### Povinné GitHub Actions secrets
Nastavit v GitHub → Settings → Secrets and variables → Actions → New repository secret:
- `SUPABASE_DB_URL`: PostgreSQL connection string z nastavení Supabase Database. Použít přímé připojení nebo session pooler (ne transaction pooler) podle síťové podpory.
- `SUPABASE_URL`: projektové API URL, např. `https://<project-ref>.supabase.co`.
- `SUPABASE_SERVICE_ROLE_KEY`: service-role secret pouze jako GitHub Actions secret; nikdy do repozitáře ani klientského JavaScriptu.
- `BACKUP_ENCRYPTION_PASSPHRASE`: dlouhé unikátní heslo pro šifrování archivu. Uchovat také mimo GitHub na bezpečném místě, jinak nepůjde archiv obnovit.

Bez těchto čtyř secrets workflow skončí s jasnou chybou a žádný backup nevytvoří.

### Požadovaný produkční režim
- Denní automatický PostgreSQL backup mimo hlavní hosting, šifrovaný.
- Samostatný export Storage objektů.
- Uchovávat více verzí a alespoň jednu kopii mimo účet poskytovatele. GitHub Actions artifact je jen krátkodobá druhá kopie; pro skutečnou nezávislou zálohu je nutné pravidelně kopírovat šifrovaný archiv do odděleného úložiště nebo offline.
- Před zásadní migrací vytvořit dodatečný backup.
- Nikdy neukládat service_role, sb_secret, hesla, auth exporty nebo osobní data do veřejného Git repozitáře.
- Pravidelně provést test obnovy do odděleného projektu.
- Dokumentovat datum, rozsah, umístění a výsledek testu obnovy.

### Stav k 30. 12. 2026
V repozitáři existuje zdrojová záloha ve větvi backup/pre-premium-2026-12-30 a související dokumentace. Tato větev není kompletní živý databázový backup a nesmí být za něj považována. Plný export databáze, Auth a Storage je samostatný úkol, který je nutné bezpečně dokončit.

## 6. Vlastní doména .cz

Plán:
1. Registrovat doménu na účet a identitu provozovatele.
2. Nastavit DNS na zvolený hosting.
3. Zapnout HTTPS.
4. Nastavit redirect www/non-www a kanonickou URL.
5. Aktualizovat Supabase Auth redirect URL, e-mailové šablony a povolené originy.
6. Ověřit reset hesla, potvrzení e-mailu, přihlášení a push notifikace na nové doméně.

Vlastní doména není technicky vázána na Supabase ani Cloudflare. Její dostupnost a ochranné známky je nutné před registrací ověřit.

## 7. Budoucí Premium

Premium není implementováno tímto dokumentem. Před jeho zavedením:

- navrhnout tabulku entitlement/subscription s jednoznačným user_id, stavem, obdobím platnosti a poskytovatelem platby;
- ověřovat platby přes podepsané webhooky na serveru;
- nikdy nepovažovat klientem zaslané is_premium za důvěryhodné;
- chránit Premium RPC a data pomocí RLS a serverových kontrol;
- ukládat pouze nezbytné údaje o platbě; karetní údaje nechávat platební bráně;
- zajistit zrušení, expiraci, refundace, audit a řešení sporů;
- připravit obchodní podmínky, zásady ochrany osobních údajů, informace o ceně a předplatném a spotřebitelské procesy.

Bezplatná soutěžní férovost: placené výhody nesmí tajně měnit správnost odpovědí nebo soutěžní skóre. Oddělit kosmetické, organizační a statistické výhody od férového soutěžního základu.

## 8. Licenční a vlastnická evidence

Před veřejným komerčním vydáním:
- doplnit LICENSE pro vlastní kód a potvrdit, že provozovatel má práva k vloženému obsahu;
- vést THIRD_PARTY_NOTICES.md pro knihovny, fonty, fotografie, ikony a další cizí assety;
- u každého assetu zaznamenat původ, licenci a případné požadavky na atribuci;
- ověřit práva k názvu Mozkovna a případně registrovat ochrannou známku;
- zajistit, aby obsah dodaný uživateli nebo externími přispěvateli měl jasná pravidla licence a moderace.

Tento dokument sám o sobě není právním potvrzením vlastnictví veškerého obsahu.

## 9. Předprodukční kontrolní seznam

- [ ] Ověřit skutečný zdroj Cloudflare Pages deploymentu a vyřešit zastaralý GitHub Pages workflow.
- [ ] Přidat a otestovat oddělenou aplikační vrstvu pro Supabase.
- [ ] Zkontrolovat RLS, grants, SECURITY DEFINER funkce a veřejné RPC.
- [ ] Zavést automatické zálohy databáze a Storage mimo poskytovatele.
- [ ] Otestovat úplnou obnovu v odděleném projektu.
- [ ] Zavést monitoring chyb, uptime, výkonu a nákladů.
- [ ] Zkontrolovat rate limits, spam a ochranu proti automatizovanému zneužití.
- [ ] Ověřit e-mailové domény, reset hesla, redirect URL a push notifikace.
- [ ] Zaregistrovat vlastní doménu a ověřit její DNS/HTTPS.
- [ ] Dokončit licenční evidenci a právní dokumentaci.
- [ ] Před placeným provozem připravit platební bránu a serverově vynucovaná oprávnění.

## 10. Postup migrace poskytovatele

1. Zmrazit změny schématu a pořídit ověřený backup.
2. Založit cílovou infrastrukturu a databázi.
3. Obnovit PostgreSQL schéma a data.
4. Přenést soubory a ověřit integritu.
5. Vyřešit identity uživatelů a autentizaci; předem komunikovat případné resetování hesel.
6. Přenést serverové funkce, secrets a plánované úlohy.
7. Spustit staging kopii a testy: registrace, přihlášení, kvízy, historie, profily, oblíbení, duely, push a žebříčky.
8. Přepnout DNS/hosting a sledovat chyby.
9. Ponechat možnost návratu na původní systém do ověření migrace.

## 11. Změnová politika

Před každou zásadní změnou:
- zaznamenat aktuální commit a databázovou migraci;
- vytvořit backup;
- změnu nejprve ověřit testy;
- zkontrolovat nasazení a základní herní scénáře;
- aktualizovat tento dokument, pokud se změní architektura.

Po každém vydání zapsat commit, výsledek CI a ověření nasazené verze.

---

**Stav dokumentu:** popis současné architektury a doporučený plán. Položky označené jako požadované nebo budoucí nejsou automaticky již implementované.
