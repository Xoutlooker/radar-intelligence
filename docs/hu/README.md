# Radar – magyar változat

Ez a fork a [Radar](https://github.com/Scognamiglio1969/radar-intelligence) nyílt forrású médiafigyelőt
alakítja át magyar online sajtó figyelésére. Az eredeti funkciók változatlanul megmaradnak.

## 1. fázis: magyar nyelv, online sajtó, saját szerver

| Terület | Változás |
|---|---|
| Google News | Magyar kiadás (`hl=hu`, `gl=HU`). Projektben a **Hungarian** nyelvet vagy a **Hungary** országot kell bejelölni. |
| AI által írt szövegek | Napi összefoglaló, narratívák, Álláspont stb. **magyarul** is készülhetnek (🇭🇺 zászló az „AI writes in” kapcsolón). |
| Felület | Magyar felületi nyelv (🇭🇺 zászló). A teljes felület magyarítása a 4. fázisban készült el (lásd lent). |
| Fordítás | Az említések magyarra is fordíthatók. |
| RSS | Projektenként legfeljebb **150** csatorna (eddig 15), egyszerre 8 letöltéssel. Állítható: `RSS_MAX_FEEDS`, `RSS_CONCURRENCY`. |
| RSS-szűrés | Egy hírportál csatornájából csak azok a cikkek kerülnek be, amelyek címében vagy kivonatában valamelyik kulcsszó **szó elején** szerepel – toldalékkal is („MOL” → „MOL-nál”, „Mollal”), ékezettől függetlenül. Korábban a csatorna minden cikke bekerült. Kikapcsolható: `RSS_FILTER=0`. |
| Források kikapcsolása | `RADAR_DISABLED_SOURCES`: az egész telepítésre kikapcsolja a felsorolt forrásokat (pl. Bluesky, Mastodon, Hacker News, arXiv). |
| Megőrzés | A begyűjtött említések megőrzési ideje állítható: `RADAR_RETENTION_DAYS` (alapértelmezés 90 nap). |
| Gyűjtés gyakorisága | Új végpont: `/api/cron/collect` – gyors gyűjtés és riasztás, 15 percenként. A napi összefoglaló továbbra is reggel készül. |
| Saját szerver | `Dockerfile` + `docker-compose.yml`: Postgres + alkalmazás + ütemező. Saját Postgres támogatása (`pg` meghajtó). |
| Betűtípus | `latin-ext` betűkészlet, hogy az ő/ű is a rendes betűtípussal jelenjen meg. |

## Telepítés saját szerverre (Docker)

Kell hozzá: Docker és Docker Compose.

```bash
git clone https://github.com/<felhasznalonev>/radar-intelligence.git
cd radar-intelligence
cp .env.example .env
```

A `.env` fájlban legalább ezeket töltsd ki:

```ini
SESSION_SECRET=<hosszú véletlen szöveg, pl. openssl rand -hex 32>
CRON_SECRET=<másik hosszú véletlen szöveg>
POSTGRES_PASSWORD=<adatbázis-jelszó>
ADMIN_EMAIL=te@ceged.hu
ADMIN_PASSWORD=<első belépési jelszó>
ANTHROPIC_API_KEY=<AI-kulcs>            # vagy később a felületen: Settings → Budget
API_BUDGET_USD=30                         # havi AI-költségkeret USD-ben
RADAR_RETENTION_DAYS=730                  # 2 év archívum
RADAR_COLLECT_MINUTES=15
RADAR_TZ=Europe/Budapest
RADAR_DISABLED_SOURCES=bluesky,mastodon,hackernews,arxiv,sec-edgar,lemmy,stackexchange,github
APP_URL=https://radar.ceged.hu
```

Indítás:

```bash
docker compose up -d --build
docker compose logs -f scheduler   # látszik, mikor fut a gyűjtés
```

Az alkalmazás a `http://szerver:3000` címen érhető el. Éles használathoz tegyél elé HTTPS-t
(pl. Caddy vagy nginx).

## Első projekt beállítása

1. Lépj be az admin fiókkal, és válts magyar felületre (🇭🇺).
2. **Projektek → Új projekt**:
   - kulcsszavak (pl. cégnév, márkák, vezetők neve),
   - nyelv: **Hungarian**, ország: **Hungary**,
   - **RSS/Atom feeds**: másold be a [`rss-forrasok.txt`](rss-forrasok.txt) tartalmát.
3. Az „AI writes in” kapcsolón válaszd a 🇭🇺 zászlót.

## Magyar RSS-források

A [`rss-forrasok.txt`](rss-forrasok.txt) 23 ellenőrzött csatornát tartalmaz (2026. 12. 02-án mindegyik friss
cikkeket adott): országos hírportálok, gazdasági lapok, a Media1, a Qubit és három regionális lap.

**Nincs működő RSS-csatornája** (vagy az automatikus letöltést tiltja): Origo, RTL, Hirado.hu,
Mandiner (a csatornája szeptember óta nem frissül), HírTV, Ripost, Pesti Srácok, G7, Mérce, Forbes,
Kreatív, Nemzeti Sport. A 24.hu és a Blikk csatornája böngészőből megnyílik, de a tesztben elutasította
a szerveroldali letöltést – a saját szervereden érdemes kipróbálni. Ezek cikkei a **Google News**
forráson keresztül is bejönnek (címmel és rövid kivonattal, teljes szöveg nélkül).

## Vercel

A Vercel-telepítés továbbra is működik (`vercel.json`), de az ingyenes csomag naponta egy
ütemezett futást enged. A 15 percenkénti gyűjtéshez saját szerver kell, vagy egy külső ütemező,
amely `Authorization: Bearer <CRON_SECRET>` fejléccel hívja a `/api/cron/collect` címet.

## 2. fázis: nyomtatott sajtó

### A nyomtatott lapok online kiadásai külön forrásként

A `lib/hu-media.ts` lapregiszter tudja, melyik webcím melyik laphoz tartozik, és van-e nyomtatott
kiadása (országos és megyei napilapok, hetilapok, magazinok). Ezeknek a lapoknak az RSS-cikkei
**„Print press”** forrásként kerülnek be, a lap rendes nevével (pl. „Zalai Hírlap”). A csak online
portálok cikkei továbbra is „RSS” forrásként jelennek meg, így a riportokban és a szűrőkben külön
látszik a nyomtatott és a csak online sajtó. Ahol a csatorna megadja, a szerző az újságíró neve.

Új lap felvétele: egy sor a `MEDIA` listában (`host`, `name`, `medium`).

A [`rss-forrasok.txt`](rss-forrasok.txt) most 45 ellenőrzött csatornát tartalmaz, köztük a
Mediaworks 19 regionális napilapját (18 megyei lap és a Dunaújvárosi Hírlap).

### E-lap (PDF) feltöltése

Menü: **Beállítás → Nyomtatott sajtó (PDF)**. Megadod a lap nevét és a megjelenés napját, és
feltöltöd a PDF-et (egyszerre többet is).

- A Radar kiolvassa a PDF szövegét, a nagyobb betűs címek mentén cikkekre bontja, és alapból
  csak a projekt kulcsszavaira (vagy lekérdezési tervére) illeszkedő cikkeket veszi fel.
  Bejelölhető, hogy a lap minden cikke bekerüljön.
- Az említés címe a cikk címe, a szövege elején az oldalszám áll: `[5. oldal] …`.
- **Szövegréteg kell:** az e-lapok PDF-jei általában ilyenek. A szkennelt (csak képből álló)
  oldalakat a Radar jelzi, de nem olvassa ki (OCR nincs benne).
- A PDF-et nem tárolja, csak a felvett cikkek szövegét. Ugyanaz a fájl kétszer feltöltve nem duplikál.
- A hangnem és a témák a következő gyűjtési körben kerülnek rá (vagy a „Frissítés most” gombbal).
- Fájlméret-korlát: `PRINT_MAX_UPLOAD_MB` (alapértelmezés 150 MB).
- Feltölteni a projekt tulajdonosa vagy adminisztrátor tud.

Fontos: a lapok e-kiadásai előfizetéshez kötöttek. Sajtófigyelési célú, rendszeres felhasználásukhoz
általában a kiadó engedélye (licenc) kell.

### Pontosabb kulcsszó-illesztés minden forrásra

Minden forrásnál (nem csak az RSS-nél) a kulcsszónak **szó elején** kell állnia, kis- és
nagybetűtől, illetve ékezettől függetlenül: a „MOL” megtalálja a „MOL-nál”, „Mollal” alakot, de a
„kamoly” szót már nem. A rövid nevek hamis találatai (pl. „Molnár”) a projekt **kizáró szavaival**
szűrhetők. (`lib/text-match.ts`)

## 3. fázis: podcastfigyelés

### Podcast-csatornák

A podcastok RSS-csatornáit ugyanabba a **RSS/Atom feeds** mezőbe kell beírni, mint a hírportálokét. A
Radar a hangfájl-melléklet alapján felismeri az epizódokat, és **„Podcasts”** forrásként veszi fel őket
(„Műsor · 60 min” formában). Ajánlott lista: [`podcast-forrasok.txt`](podcast-forrasok.txt), 27
ellenőrzött magyar műsor (közélet, rádió, gazdaság, tudomány). Ez nagyjából heti 80 óra hanganyag.

Az epizód **leírását** a Radar azonnal átnézi, ugyanúgy, mint egy cikkét. Ez beállítás nélkül működik.

### Átirat: ami az adásban elhangzik

Ha be van állítva egy beszédfelismerő szolgáltatás (`STT_*`), a Radar **le is írja az adásokat**, és
megkeresi, hol hangzanak el a projekt kulcsszavai:

- 10 percenként fut (`/api/cron/transcribe`, az ütemező hívja), a legfrissebb epizódokkal kezdve.
- Minden epizódot csak egyszer ír le, akárhány projekt figyeli.
- A találat a környezetével és **időbélyeggel** kerül az említésbe:
  `🎧 3 említés az adásban — [12:34] …`. A teljes szöveg az elemzéshez is átmegy.
- A kizáró és kötelező szavakat a találat környezetében nézi, nem a teljes adásban.
- Napi perckeret: `PODCAST_DAILY_MINUTES` (alapértelmezés 600 perc). Ami nem fér bele, másnap kerül sorra.
- Állapot: **Tények és ellenőrzések → Podcastok** oldal, „Átirat” blokk (átírt, sorban álló, hibás
  epizódok, mai felhasználás).

Bármilyen OpenAI-kompatibilis beszédfelismerő működik:

| Szolgáltatás | Beállítás |
|---|---|
| Groq | `STT_BASE_URL=https://api.groq.com/openai/v1`, `STT_API_KEY=…`, `STT_MODEL=whisper-large-v3` |
| OpenAI | `STT_API_KEY=…`, `STT_MODEL=whisper-1` |
| Saját szerver (faster-whisper alapú, OpenAI-kompatibilis) | `STT_BASE_URL=http://szerver:8000/v1`, kulcs nélkül |

Olyan modellt válassz, amely szakaszonkénti időbélyeget ad (`verbose_json`): ilyen a Whisper-család.
Ahol ez nincs, az időbélyeg csak 10 perces pontosságú. Magyar beszédhez nagy (large-v3) modell
ajánlott: a tesztben a kis („small”) modell érthető, de hibás szöveget adott.

A hang darabolásához **ffmpeg** kell. A Docker-kép tartalmazza.

## 4. fázis: magyar felület

A teljes felület magyarul jelenik meg: menük, oldalak, gombok, súgószövegek, hibaüzenetek,
grafikonfeliratok, a forrásbeállítások leírásai, a KPI- és adatmegbízhatósági magyarázatok és
az időszakos riport szövege. A korábban olasz nyelvű részek (import, mérőszámok, személyek,
Studio Graph, egyedi riport) is magyarul látszanak.

| Beállítás | Hatás |
|---|---|
| `RADAR_UI_LANG=hu` | Magyar felület. A Docker-telepítésben ez az alapértelmezés. |
| `RADAR_UI_LANG=en` vagy üres | Angol felület (az eredeti Radar). |

A nyelv az egész telepítésre vonatkozik. A felhasználónként választható nyelv (🇭🇺/🇬🇧/🇮🇹 zászló)
továbbra is működik; alapértéke a telepítés nyelve. A gyűjtött tartalmat (cikkeket, bejegyzéseket)
a Radar nem fordítja le, csak kérésre (🌐 fordítás).

### Hogyan működik

- A feliratok a kódban angolul (néhol olaszul) maradnak, `tr("…")`, `trf("… {0} …", érték)` vagy
  `pick(lang, olasz, angol)` hívásba csomagolva (`lib/tr.ts`).
- A magyar szöveg a `lib/i18n-hu-text.ts` szótárban van, kulcsa a pontos forrásszöveg. A `{0}`, `{1}`
  helyőrzők a fordításban szabadon áthelyezhetők.
- Egy fordítás javításához elég a szótárban átírni a magyar oldalt; az alkalmazást újra kell építeni.
- A `tests/hu-ui.test.ts` teszt minden feliratot kigyűjt a kódból, és jelzi, ha valamelyiknek nincs
  magyar fordítása. Új felirat felvételekor ezért a szótárba is be kell írni.

### Ami még angol

- Néhány ritka szerveroldali hibaüzenet (pl. API-hívások technikai hibái).
- Az MCP-végpont eszközleírásai az MI-kliensek felé (a felületen már magyarul látszanak).
- Az AI-nak szóló utasítások (promptok): ezek nem jelennek meg a felületen; az AI magyarul válaszol,
  ha a projekt tartalomnyelve magyar.

## 5. fázis: magyar exportfájlok

`RADAR_UI_LANG=hu` mellett az exportált fájlok is magyarul készülnek: Word, Excel, PowerPoint, PDF,
az egyedi riport és az időszakos riport.

| Terület | Változás |
|---|---|
| Feliratok | Címek, táblázatfejlécek, Excel-munkalapnevek (legfeljebb 31 karakter, egyedi), diák, lábléc, oldalszám. |
| Tárolt értékek | A hangnem, az álláspont, a válságszint, az egészségminősítés, a lendületkvadráns és az érzelmek magyarul jelennek meg. Az országnevek is (Magyarország, Németország…). |
| Számok és dátumok | Magyar formátum: `1 323`, `2026. december 3.`. |
| MI-tájékoztató | Az (EU) 2024/1689 rendelet (MI-rendelet) 50. cikke szerinti tájékoztatás magyarul: minden oldal alján, a megjegyzésekben és a fájl metaadataiban. |
| PDF betűtípus | A PDF eddig a beépített Helvetica betűtípust használta, amelyből hiányzik az ő és az ű: ezek eltűntek a szövegből (a „főváros” „fváros” lett). Most a PDF a Liberation Sans betűtípust ágyazza be (`lib/fonts/`, SIL Open Font License 1.1). Ennek ugyanazok a betűméretei, mint a Helveticáé, így a tördelés nem változik. |
| Javítás | A válságradar csúcsnapi tartalmainál a cím nélküli közösségi bejegyzések „null” helyett a szövegük elejével jelennek meg. |

A tárolt AI-szövegek (napi összefoglaló, Álláspont, kommentárok) azon a nyelven maradnak, amelyen készültek.
A korábban elmentett riasztások szövege is változatlan; az újak már magyarul készülnek.

## 6. fázis: a maradék olasz és angol szövegek

A 4. és az 5. fázis után néhány helyen még olasz (ritkábban angol) szöveg maradt. Ezek most magyarul jelennek meg:

| Terület | Változás |
|---|---|
| Hibaüzenetek | Az API-végpontok és a szerveroldali műveletek üzenetei (pl. „Progetto non trovato”, „not authorized”, „Invalid name or email.”) magyarul jelennek meg: felhasználó felvétele, jelszócsere, beállítások, importálás, Studio Graph, riportok, AI-hibák (hiányzó kulcs, költségkorlát, időtúllépés). |
| Fájlimportálás | A munkafolyamat lépései, az állapotok, a figyelmeztetések, az oszlopok felismerésének indoklása és a normalizált export (Excel/CSV) oszlopfejlécei és munkalapnevei. |
| Grafikonok | A Studio Graph diagramtípus-leírásai, a hőtérkép napjai, az érzelmek, a tengelyfeliratok és az eszköztippek. |
| Dátumok és számok | Ahol a kód rögzítetten olasz formátumot használt (`it-IT`, pl. „gen 26”), most magyar formátum van. |
| Napló (PowerShell) | A `docker compose logs` kimenetében a gyűjtés, a feldolgozás és az ütemező (scheduler) üzenetei magyarul jelennek meg. Az ütemező a `RADAR_UI_LANG` beállítást a `docker-compose.yml`-ből kapja. |
| Telegram | A riasztási és a napi összefoglaló-értesítés szövege. |

Változatlan maradt (szándékosan):

- Az AI-nak szóló utasítások (promptok) és az AI-nak átadott adatsorok; az AI a tartalomnyelv beállítása szerint válaszol.
- A demóadatok és a szövegfelismeréshez használt olasz kulcsszólisták.
- A már elmentett tartalmak (riportkommentárok, lekérdezés-jegyzetek) azon a nyelven maradnak, amelyen készültek.

## 7. fázis: csoportok és projekt-hozzáférés

Eddig egy új felhasználó (tag) csak a saját projektjeit és az „egész csapattal megosztott” projekteket látta, ez utóbbiakat csak olvasásra. Most egy projekt kiosztható felhasználóknak és csoportoknak is.

| Szerep | Mit lát, mit tehet |
|---|---|
| Adminisztrátor | Minden projektet lát és szerkeszt, csoportokat kezel. |
| Tulajdonos (a projekt létrehozója) | Látja, szerkeszti, törli a projektet, és jogot oszt ki rá. |
| Szerkesztő | Látja a projektet, és módosíthatja a beállításait, a lekérdezéseit és a forrásait. |
| Olvasó | Látja az adatokat és a jelentéseket, de nem módosíthat. |

- **Csoportok:** Beállítások → Csapat → Csoportok. Itt hozhatók létre, nevezhetők át és törölhetők a csoportok, és itt vehetők fel vagy vehetők ki a tagjaik.
- **Hozzáférés kiosztása:** Projektek → a projekt kiválasztása → Hozzáférés. Felhasználónak vagy csoportnak, olvasó vagy szerkesztő szinttel. Ha valaki több úton is kap jogot (közvetlenül és csoporton át), a legerősebb érvényes.
- Projektet törölni csak a tulajdonos vagy egy adminisztrátor tud (a szerkesztő nem).
- Ha egy csoportot, felhasználót vagy projektet törölnek, a hozzá tartozó jogok is megszűnnek.
- Új adatbázistáblák: `user_groups`, `user_group_members`, `project_access`. Indításkor automatikusan létrejönnek; a meglévő adatok nem változnak.

## Következő lépések

- OCR a szkennelt PDF-oldalakhoz.
