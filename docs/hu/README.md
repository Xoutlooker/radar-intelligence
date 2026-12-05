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

## 8. fázis: YouTube

A YouTube-csatlakozó eddig is benne volt a Radarban, de 2026 végén a Google megváltoztatta a keretet: a keresésre (search.list) projektenként külön napi **100 hívás** jut, minden más (videó-adatok, csatornák feltöltései) a napi 10 000 egységes keretből megy. A keretek csendes-óceáni idő szerint éjfélkor, magyar idő szerint reggel 9 körül nullázódnak. A régi csatlakozó egy körben 2 keresést indított, ezért 15 perces gyűjtés mellett 1–2 óra alatt elfogyott a keret, utána egész nap HTTP 403 jött. Ezért a YouTube-ot két útra bontottuk.

**1. Kulcsszavas keresés, napi kerettel.**
- Egy keresés egy hívás: a lekérdezés kifejezéseit (legfeljebb 5-öt) a YouTube saját VAGY-operátorával (`|`) fűzi össze, a kizárt szavakat `-` előtaggal.
- A projekt országára és nyelvére szűr (`regionCode=HU`, `relevanceLanguage=hu`), és csak az utolsó 72 óra videóit kéri.
- A napi keret (`YOUTUBE_DAILY_SEARCHES`, alapból 90, így marad tartalék kézi próbára) egyenlően oszlik el a YouTube-ot használó projektek között. A keresések egyenletesen oszlanak el a nap folyamán: két projektnél projektenként kb. félóránként jut egy. Ha a Google mégis kerethibát ad, aznapra nincs több keresés. A napló mutatja: „[youtube] mai keresések: 12/90”.
- A keresési találatoknál a Radar lekéri a teljes leírást és a címkéket is (a keresés csak kb. 160 karaktert ad). Így a kulcsszószűrő a leírás végén vagy a címkék között szereplő nevet is megtalálja.
- `YOUTUBE_PROJECTS=3` → csak a megadott projektek használják a YouTube-ot. Így például a minta „Artificial Intelligence” projekt nem viszi el a keret felét.

**2. Csatornafigyelés, a keresési keret nélkül.**
- A megadott csatornák utolsó 10 feltöltését minden körben megnézi. A videót akkor tartja meg, ha a címében, a leírásában vagy a címkéi között szerepel a projekt valamelyik kulcsszava (szó elején, ékezettől függetlenül, ugyanúgy, mint az RSS-nél).
- Csatornánként 1 egység megy a nagy keretből (20 csatornánál kb. napi 2 500 a 10 000-ből), a 100 keresésből nem fogy. Egy körben minden projekt ugyanazt a lekérést használja.
- Beállítás: Beállítások → Források → YouTube → „Figyelt csatornák” (vagy `YOUTUBE_CHANNELS`). Megadható @név, csatornalink vagy UC… azonosító, vesszővel elválasztva. A javasolt, ellenőrzött magyar lista: `docs/hu/youtube-csatornak.txt` (15 csatorna: Partizán, Telex, 444, 24.hu, Index, ATV, Hír TV, TV2, M1, NKE, Magyar Honvédség stb.). A lista alján egy bemásolható sor is van.

**Bekötés lépései**
1. https://console.cloud.google.com → új projekt (pl. „Radar”).
2. APIs & Services → Library → **YouTube Data API v3** → Enable.
3. APIs & Services → Credentials → Create credentials → **API key**. A kulcsot érdemes korlátozni: API restrictions → csak a YouTube Data API v3.
4. A Radarban: Beállítások → Források → YouTube → API-kulcs, valamint a figyelt csatornák. A forrás azonnal bekapcsol, a következő körben már gyűjt.
5. Ellenőrzés: `docker compose logs --since 30m app | Select-String "youtube"` – keresés után `[ingest] youtube/query "…": N grezze`, illetve `[youtube] mai keresések: …`.

A kulcs ingyenes, bankkártya nem kell hozzá. Számlázást csak akkor kér a Google, ha valaki keretbővítést igényel; ahhoz előbb megfelelőségi ellenőrzésen kell átmenni.

**Hibaüzenetek** (Beállítások → Források, a YouTube sorában):
- „elfogyott a napi keret” – reggel 9 körül újraindul, a csatornafigyelés közben is megy;
- „nincs engedélyezve a YouTube Data API v3” – a 2. lépés maradt ki;
- „az API-kulcs érvénytelen” – elírt vagy törölt kulcs.

**Korlátok**
- A videóban elhangzó szöveget nem látjuk. Más csatornák feliratait az API csak a tulajdonos engedélyével adja ki, a hang letöltése pedig a YouTube felhasználási feltételeibe ütközik. A Radar csak a címet, a leírást és a címkéket olvassa.
- A YouTube API szabályzata szerint az API-ból kapott adatot (cím, csatornanév, leírás, nézettség) legfeljebb 30 napig szabad tárolni frissítés nélkül. Ezért a YouTube-említések alapból 30 nap után törlődnek (`YOUTUBE_RETENTION_DAYS`, a többi forrás megőrzési idejét nem érinti).
- A Google a keresést a saját belátása szerint rangsorolja, ezért a napi 100 keresés nem teljes körű figyelés. A fontos csatornákat érdemes a csatornafigyelésbe felvenni.

**8b javítás (2026-12-04): zajszűrés**
- Az első éles futás után az NKE-projekt YouTube-találatainak nagy része zaj volt. Az „nke” gyakori igbo és kinyarwanda szó, a „$NKE” pedig a Nike tőzsdei jele; a YouTube a `regionCode`/`relevanceLanguage` beállítást csak rangsorolásra használja.
- A legfeljebb 3 betűs, szóköz nélküli kifejezések (pl. „NKE”) kimaradnak a YouTube-keresésből. A figyelt csatornák videóinál továbbra is számítanak. Ha egy lekérdezésnek nincs kereshető kifejezése, keresést sem kap.
- Nyelvi szűrés a keresési találatokra: a videó akkor marad, ha a megadott nyelve a projekt nyelve, vagy magyar projektnél a szövege magyarnak látszik (jellegzetes szavak és ékezetek alapján). A figyelt csatornákra nincs nyelvi szűrés, mert azokat a felhasználó választotta.
- Egyszeri takarítás: indulás után az első gyűjtési körben törlődnek a magyar nyelvű projektek azon YouTube-említései, amelyeknek az AI-elemzés szerinti nyelve nem magyar. A napló kiírja a számukat és a címüket („[youtube] egyszeri takarítás: …”). Az `youtube_lang_cleanup_v1` jelző miatt ez csak egyszer fut le.

## 8d: az ütemező az app képéből indul (2026-12-05)

A `scheduler` konténer korábban egy üres node-képbe csatolta be a `scripts/scheduler.mjs`-t a Windows-mappából. Egy `docker compose up -d` után a Docker Desktop fájlmegosztása ezen megakadt, a konténer „Created” állapotban ragadt, és a 15 percenkénti gyűjtés leállt. Most a scheduler az app képéből indul (`image: radar-intelligence-app`, `command: node scripts/scheduler.mjs`), fájlcsatolás nélkül. Ennek két következménye van:
- a szkript változásai a `docker compose up -d --build`-del kerülnek át, a scheduler külön újraindítása nem kell;
- a scheduler csak akkor indul el, ha az app képe már elkészült. Ezért az első indításnál és frissítéskor mindig `--build` kell.

Ha egy régi, beragadt scheduler-konténer akadályozza az indítást: `docker rm -f radar-intelligence-scheduler-1`, utána `docker compose up -d scheduler`.

## 9. fázis: LinkedIn (2026-12-05)

Két LinkedIn-csatlakozó van, és mást tudnak:

| | LinkedIn (web) | LinkedIn (oldal) |
|---|---|---|
| Mit lát | bárki **nyilvános** LinkedIn-posztját és -cikkét, amelyet a Tavily keresője indexelt | csak a **saját** céges oldal posztjait |
| Hogyan | Tavily kereső-API (`include_domains: linkedin.com`), a LinkedInhez nem nyúl | a LinkedIn hivatalos Community Management API-ja |
| Mit ad | címet, részletet, szerzőt, dátumot; engagement-mutatót nem | a poszt teljes szövegét |
| Feltétel | ingyenes Tavily-kulcs | jóváhagyott LinkedIn-alkalmazás és az oldal adminisztrátorának tokenje |

### LinkedIn (web) – ezt érdemes bekapcsolni

- **Keret:** a Tavily ingyenes csomagja havi 1 000 kredit, egy alap keresés 1 kredit. A régi kód körönként és projektenként 2 keresést indított, ami 1–2 nap alatt elfogyasztotta volna a havi keretet. Most a havi keret (`TAVILY_MONTHLY_SEARCHES`, alapból 900) egyenlően oszlik el a projektek között, a hónap folyamán arányosan adagolva, körönként projektenként legfeljebb 1 keresés (`lib/tavily-quota.ts`). Két projektnél ez projektenként kb. napi 15 keresés. Egy lekérdezés így néhány óránként kerül sorra. Kerethiba (HTTP 432) után abban a hónapban nincs több keresés. A napló kiírja: „[linkedin] Tavily-keresések ebben a hónapban: 12/900”.
- **`LINKEDIN_PROJECTS=3,5`** → csak a megadott projektek használják (javasolt: a két NKE-projekt).
- A keresésbe a lekérdezés fő kifejezései kerülnek (pl. `"Kis Norbert" OR "Norbert Kis"`). A további feltételeket (pl. „NKE-kapcsolat”) a Radar központi szűrője alkalmazza a találatokra. A legfeljebb 3 betűs rövidítések (NKE) kimaradnak a keresésből, mint a YouTube-nál.
- A dátumot most a Tavily-tól kérjük le (`include_published_date`). Korábban minden poszt a lekérés idejével került be.
- **Bekötés:** app.tavily.com → regisztráció (bankkártya nem kell) → API key. Utána a Radarban: Beállítások → Források → LinkedIn (web) → Tavily API-kulcs. Végül a `.env`-be: `LINKEDIN_PROJECTS=3,5`, és `docker compose up -d`.
- **Adatvédelem:** a Tavily amerikai szolgáltatás; csak a keresőkifejezés (a figyelt nevek és kifejezések) megy ki hozzá. A cégszabályzattal érdemes egyeztetni, mint a Groqnál.
- **Korlát:** csak az látszik, amit a Tavily indexelt. A LinkedIn-posztok nagy része bejelentkezés mögött van, ezért ez a figyelés nem teljes körű.

### LinkedIn (oldal) – csak a saját oldalhoz

- Az NKE LinkedIn-oldalának saját posztjait hozza be. Ehhez egy LinkedIn-fejlesztői alkalmazás kell, amely jóváhagyott Community Management API-hozzáféréssel rendelkezik (a LinkedIn egyenként bírálja el; a Standard szinthez ellenőrzött szervezeti weboldal és az alkalmazás oldalhoz kötése kell). Kell továbbá egy olyan felhasználó hozzáférési tokenje, aki az NKE-oldal adminisztrátora vagy tartalom-adminisztrátora (`r_organization_social`). A token 60 nap után lejár.
- A régi kód a 202409-es API-verziót kérte, amelyet a LinkedIn 2025 szeptemberében kivezetett. Most a `LINKEDIN_API_VERSION` állítja (alapból 202609). Egy verziót a LinkedIn legalább egy évig támogat, ezért **évente frissíteni kell**. Ha lejárt, a Források oldal ezt írja ki.
- A hibák most érthetők: lejárt token (401), hiányzó jogosultság vagy szerep (403), elavult verzió.
- **Hívásszám:** a Development tier alkalmazásonként napi 500, tagonként napi 100 hívást enged. A Radar az oldal posztjait 30 percig megtartja, és ezt minden projekt és lekérdezés közösen használja (napi kb. 48 hívás). A projekt kifejezéseire helyben szűr.
- **Lépések (az NKE-oldal adminjaként):**
  1. developer.linkedin.com → My apps → **Create app**: név (pl. „NKE Radar”), LinkedIn Page: az NKE hivatalos oldala, adatvédelmi tájékoztató URL-je, logó.
  2. Az alkalmazás **Settings** fülén: **Verify** → a kapott linket az oldal adminja (te) megnyitja és jóváhagyja.
  3. **Products** fül → **Community Management API** → Request access → kérőlap (egyetemi e-mail, felhasználás: a saját oldal posztjainak belső figyelése). A LinkedIn bírálja el; elutasítás esetén új alkalmazással lehet újra próbálkozni.
  4. Jóváhagyás után: **Docs and tools → OAuth Token Tools → Token generator** → az alkalmazás kiválasztása → jogosultság: `r_organization_social` → bejelentkezés és jóváhagyás → a tokent ki kell másolni (60 napig érvényes).
  5. **Organization ID:** az oldal adminfelületének címében lévő szám (`linkedin.com/company/12345678/admin/` → `12345678`).
  6. A Radarban: Beállítások → Források → LinkedIn (oldal) → Access Token és Organization ID.

## Következő lépések

- OCR a szkennelt PDF-oldalakhoz.
