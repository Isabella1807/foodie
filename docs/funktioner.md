# foodie — alle funktioner

Dette er en beskrivelse af ALT, appen kan, uden noget om det nuværende udseende.
Den er skrevet, så en designer (eller et designværktøj) kan lave nye forslag til,
hvordan det hele kan sættes op mere overskueligt.

## Kontekst

- Privat app til én bruger, der vil tabe sig i et roligt, bæredygtigt tempo.
- Bruges næsten kun på telefonen (installeret som app fra browseren, en PWA). Virker også på computer.
- Alle tekster er på dansk. Tonen er støttende, aldrig skældende: en høj dag er ikke en fejl, en hyggedag er planlagt.
- Virker uden net: alt vises fra en lokal kopi, og ændringer sendes op, når nettet er tilbage. Der er en lille tekst, når noget venter på at blive sendt.
- Login med email og kodeord, første gang. Log ud ligger på madliste-siden.

## Hvad der bruges hvor tit (til at prioritere)

- Flere gange dagligt: logge et måltid, se hvor mange kalorier der er tilbage i dag, se om protein og fibre følger med.
- Én gang dagligt: sætte kryds for bevægelse, veje sig (hver anden dag), evt. markere dagen som hyggedag.
- Et par gange om ugen: kigge i kalenderen (ugen og måneden), se vægtgrafen og tempoet.
- Sjældent: rette mål, udfylde krops-tal, rydde op i madlisten, slå notifikation til.

### Hvad koster hvad (på Plan-fanen, starter foldet sammen)
En prisliste over, hvad hver ting flytter på måldatoen, delt i to: ting der sker ÉN gang (en sprunget træning, en dag over målet, en sprunget hyggedag) og ting der sker HVER dag fremover (100 kcal mere om dagen, syv timer i stedet for seks). Forskellen er pointen: én sprunget træning er 14 timer, men 100 kcal mere hver dag er to måneder. Overskriften på den nederste liste siger måldatoen med ("Hver uge, hele vejen til juli 2028"), og teksten nedenunder gentager, at den kun gælder ved en vane — ellers læser man "+2,4 uger" som prisen for én uge. **Begge lister har to kolonner: i kalorier og i tid.** Kalorierne er det egentlige; tiden er kun den ene måde at betale dem på. Den anden er mindre mad, fordi appen sætter dagsmålet ned, når den måler et lavere forbrug. Det er derfor tids-tallet ser lille ud, og uden kalorie-kolonnen ligner "kun fem timer om ugen = +2 uger" en gratis frokost. Engangs-ting regnes som kalorier delt med dagens underskud; varige ting regnes ved at køre hele kurven igen med et andet dagligt regnskab. Under en dag skrives i timer, over to uger i uger, over to måneder i måneder. Se `planPrices` i `src/stores/data.js`.

## Planen handler kun om maden (fra 8. december 2026)
Træning er ikke et krav og kan ikke "mangle". Kurven tegnes på forbruget UDEN træning: det målte forbrug den dag planen startede, minus hvad den loggede bevægelse gav pr. dag i samme periode (`planBasis`, gjort op med samme vægt på dagene som forbruget selv, se `burnDayWeight` i `src/lib/burn.js`). Spiser man sit dagsmål, følger man linjen. Al træning er ekstra: den bringer én foran og lægger sig fuldt ud på hygge-kontoen, og en dag uden træning trækker intet fra. Der er intet ugemål, og rækken "Træning i planen" under "Mine mål" er væk (`plan_minutes` og `plan_days` findes stadig i databasen, men bruges ikke). **Hyggedagen er taget helt ud af kurven**: før lå der en hyggedag på 2.500 kcal hver 14. dag i planen som et dagligt tillæg, man ikke kunne se nogen steder. Nu er kurven ét regnestykke (forbrug uden træning minus dagsmål), og hygge-kontoen viser kun det, der er sket: under målet og træning giver plus, over målet giver minus den dag. Knappen "Marker som hyggedag" er stadig kun en markering og ændrer ikke regnestykket. Datoen for målvægten som et spænd af år måles på de seneste 90 dages vejninger, ikke fra planens start, så den ikke forsvinder, når der lægges en ny plan. Forhåndsvisningerne under "Mine mål" og kortet "hvis jeg spiser" siger nu udtrykkeligt, at tallene er for maden alene. **En plan startet før 8. december 2026 beholder sin startdag og startvægt** (`FOOD_ONLY_FROM` i `src/lib/plan.js`): hygge-kontoen og "foran/bagud" tæller stadig fra den dag, man begyndte. Kun linjen er tegnet om én gang, på forbruget som det var målt 8. december (`planStartBurn`), og står fast derefter. Der er intet at trykke på.
Afsnittet herunder beskriver, hvordan det var før, og gælder ikke længere.

## (Før 8. december 2026) "Træning i planen" — træningens længde og antal dage
Før stod der fast "en time, seks dage om ugen" i koden. Laver man i virkeligheden 45 minutter, passede måldatoen ikke, og hver enkelt 45-minutters gang faldt under dagsgrænsen og talte som nul. Nu sættes begge dele under "Mine mål" (`plan_minutes`, `plan_days`), og alt følger med: hvad én træning er værd, grænsen for at en dag tæller, ugens mål, hyggedagens manglende træning, prislisten og kurven. Med hendes tal: 60 min × 6 dage = juli 2028, 45 min × 6 = august 2028, 45 min × 7 = juli 2028 (altså det samme som en time seks dage om ugen). Kræver kolonnerne — se bunden af `sql/schema.sql`.
Felterne står UNDER hinanden med tekst ved siden af ("Minutter pr. gang 60", "Dage om ugen 6") og er udfyldt med de nuværende værdier fra start. To smalle kasser side om side uden etiketter var ikke til at bruge. Bemærk: `style.css` har en global regel `label { flex-direction: column }`, så et vandret felt-layout skal sætte `flex-direction: row` selv.
**Begge felter viser måldatoen, MENS man taster**, så man kan sammenligne valg før man gemmer: "Med 7 × 45 min rammer du 65 kg i juli 2028". Samme på "Laveste dagsmål". Getteren hedder `planArrivalFor({ minutes, days, floor })` og kører hele kurven igennem med de midlertidige værdier.

## "Appen må ikke gå under" — bunden under det tal, appen sætter
Det automatiske dagsmål er forbruget minus underskuddet. Falder forbruget, falder målet — også når det falder, fordi der blev sprunget en træning over. Uden en bund ville mindre motion altså betyde mindre mad, og det er en dårlig handel for den, der i forvejen ikke spiser meget. **Beskyttelsen er slået til som standard**: bunden er dit eget daglige mål (`kcal_goal`), med mindre man selv sætter `min_kcal`. Appen må altså gerne give MERE at spise, når forbrændingen tillader det, men aldrig mindre end det, man selv har valgt. Før var standarden 1200, så appen kunne skære i maden uden at nogen havde bedt om det — det var forkert, og en bruger skal ikke selv finde og tænde et værn mod noget, appen ikke burde gøre. Rammer regnestykket bunden, og går planen helt i stå, SIGER kortet det ("går i stå omkring 66,6 kg") i stedet for at stå tomt. **Det er en bund under APPENS tal, ikke en regel for hvad brugeren skal spise** — feltet hed først "Spis aldrig under", og det blev læst som en ordre om at tvinge mad ned på dage uden appetit. Rammer målet bunden, rykker MÅLDATOEN i stedet, og maden bliver stående. Appen går aldrig under 1200 uanset hvad. Bunden bruges både af dagsmålet og af plan-kurven, så måldatoen viser den rigtige pris. Eksempel med hendes tal: bund 1200 giver juli 2028, bund 1400 giver januar 2029, bund 1500 giver september 2030. Kræver kolonnen `min_kcal` — se bunden af `sql/schema.sql`.

### Hvis jeg spiser (på Plan-fanen, starter foldet sammen)
En tabel med ét kalorietal pr. række omkring dagsmålet (−150 til +300) plus et felt til at prøve sit eget tal. Hver række viser måldatoen og hvor meget den flytter sig i forhold til planen. **Rækkerne fastfryser tallet hele vejen til målet**, mens planen sætter dagsmålet ned, efterhånden som vægten falder — derfor står der en anden dato ud for det nuværende dagsmål end på plan-kortet, og det forklares direkte i kortet. Går regnestykket ikke op, står der "aldrig". Kurven kan nu køre på enten kg/uge (`rate`) eller et fast dagsmål (`fixedGoal`).

## Én måldato, ét sted
Er der lagt en plan, står måldatoen KUN på plan-kortet. Før viste plan-kortet, "statistik" og "forventet tid til målet" tre forskellige datoer på samme side (juli 2028, oktober 2028, august 2029). Statistik-kortet på Plan-fanen er fjernet, og forecast-kortet holder mund om sin egen udregning, når planen findes: det bliver til "dine krops-tal", hvor man taster højde, alder og køn. Plan-kortet viser det næste skridt på 5 kg med måned og målvægten som et spænd af år (se "Min plan"); en måneds-dato for målvægten står kun i de to hvad-nu-hvis-kort, "hvis jeg spiser" og "hvad koster hvad", som begge regner på den samme låste kurve.

## Lange forklaringer ligger bag et link
Kortene viser tal. Forklaringerne ligger bag et link, der husker sin egen tilstand og starter LUKKET: "hvordan virker planen?" på plan-kortet, "hvad betyder tallene?" på mine mål, og "hvad betyder bagud?" på protein og fibre. `useCollapse(key, defaultOpen)` styrer det.

## Kort, der kan foldes sammen
Tryk på overskriften på et kort for at folde det sammen; tryk igen for at åbne det. Det gælder min plan, bevægelse, forslag, statistik, protein og fibre over tid, vægt, vægtudvikling og mine mål. Hvert kort husker sin egen tilstand i browseren (`localStorage`, nøgler med `foodie.card.`), så det følger ikke med til en anden telefon — det er en visnings-indstilling, ikke data. Er lageret blokeret, åbner kortene bare som normalt. Teknisk: `src/lib/useCollapse.js` giver `box.open` og `box.head`, som spredes ud på overskriften; kortets section får klassen `collapsed`, og CSS skjuler alt andet end overskriften, så kortenes egne layouts ikke røres. **`useCollapse` returnerer `reactive(...)` og ikke et almindeligt objekt** — i et almindeligt objekt pakkes ref'erne ikke ud i skabelonen, så `box.open` ville være selve ref'en, som altid er sand, og kortet ville aldrig lukke.

## Navigation

Fem faner i bunden: **I dag**, **Plan**, **Krop**, **Kalender**, **Mad**. Fanerne deler bredden ligeligt, så alle fem kan være på en smal telefon.

---

## Fane 1: I dag
Forsiden handler KUN om i dag. Planen, vægtudviklingen, målene og protein/fibre-oversigten ligger på fane 2, så man ikke skal scrolle forbi dem hver morgen. Rækkefølgen på forsiden er: dagens tal, plan-linjen, hygge-kontoen, tilføj spiste ting, dagens måltider, bevægelse, vægt (vej dig), statistik og til sidst forslag. På en bred skærm står statistik og forslag i en kolonne ved siden af.

### Øverst: dagens tal
- Dagens dato med ugedag.
- Stort tal: kalorier spist i dag / dagens mål.
- Fire små målere for protein, kulhydrat, fedt og fibre: gram spist / dagens mål i gram. Protein og fibre skal NÅS (bliver "grøn" når man er der), fedt og kulhydrat er en øvre grænse (markeres når man er over). En note fortæller, hvis nogle af dagens måltider ikke har tal for et næringsstof, så tallet er i underkanten.
- En lille markering: "I underskud denne uge" eller "Over målet denne uge".
- To målere: "X kcal tilbage af Y i dag" (eller "X kcal over dagens Y") og "X kcal under/over målet i denne uge". Ugen regnes kun på de dage, der faktisk er logget.
- Tekst "Gemmes online, når du har net igen", når der ligger ændringer i kø.

### Start-hjælp
- Er madlisten tom, tilbydes en startliste med almindelige madvarer, der kan hentes med ét tryk.

### ~~Til dig~~ (fjernet)
- Kortet med én opmuntrende besked er fjernet, fordi beskederne ikke blev læst. Reglerne i `src/lib/encourage.js` bruges stadig til den korte besked i den faste notifikation, hvis den er slået til.

### Log et måltid ("Hvad har du spist?")
- Et søgefelt. Uden søgning vises de 6 senest brugte varer som knapper. Med søgning vises varer, hvor et ord begynder med det skrevne, først; højst 8 ad gangen med et link "vis alle N varer".
- En knap til at skanne stregkode (kameraet åbner i fuld skærm og leder efter EAN/UPC). Kendes koden, hopper man direkte til "hvor meget?". Kendes den ikke, slås den op i Open Food Facts (gratis, åben database) og lander som udkast i den fulde formular med navn, kalorier, protein/kulhydrat/fedt/fibre pr. 100 g og evt. portionsstørrelse. Kan kameraet ikke bruges, kan tallene under stregkoden tastes manuelt.
- Skriver man mindst to bogstaver, foreslås også op til 5 almindelige fødevarer fra Den Danske Fødevaredatabase (Frida, DTU), fx "Gulerod, dansk, rå · 24 kcal", med kalorier, protein, kulhydrat, fedt og fibre pr. 100 gram. Ét tryk lægger varen på ens egen liste og går til "hvor meget?". Kilden nævnes over forslagene. Basen har ingen stregkoder.
- Skriver man et navn, der ikke findes i listen, kan man oprette det på stedet:
  - Vælg hvad tallet gælder for: 1 portion, 1 styk, 100 gram eller 100 milliliter.
  - Skriv kalorier (pr. portion / pr. styk / pr. 100 g eller ml).
  - Valgfrit: hvad vejer ét styk eller én hel/portion (ikke hele pakken). Et hint siger, at feltet skal stå tomt for varer, man tager lidt af ad gangen (remoulade, havregryn).
  - En hjælpetekst viser, hvad appen har regnet ud (fx "Én hel ≈ 460 kcal").
  - Knapper: "Log X kcal" (portion logges direkte) eller "Vælg mængde" (gram/ml/styk går videre til mængde-valget), "Gem kun i listen", "Tilføj med protein, kulhydrat, fedt og fibre i stedet" (fuld formular), "Byg … som en ret af flere varer".
- Uden søgning er der også et link "Byg en ret af flere varer".

### "Hvor meget?" (mængde-valget, efter man har trykket på en vare)
- Hurtigvalg som knapper med kalorietal på hver:
  - Portionsvare: en kvart, en halv, en hel, 2, 3.
  - Vare med kendt styk-vægt (fx en kiks på 13 g): en kvart, en halv, 1 styk, 2 styk, 3 styk (med gram i navnet).
  - Varer fra Fødevaredatabasen, som man tæller i stedet for at veje, får deres husmål med: rugbrød og pålæg i skiver, remoulade og mayonnaise i spiseskefulde, smør i teskefulde, æg og gulerødder i styk. Knapperne siger så "2 skiver" i stedet for "2 styk", og protein og fibre regnes med uden at man skal veje noget. Vægtene ligger i `src/lib/portions.js` (en skive rugbrød = 45 g, en spiseskefuld remoulade = 15 g osv.).
  - Vare i gram/ml uden styk-vægt: 25, 50, 100, 200, 300 gram (eller ml).
  - Stor pakke (over 350 g/ml, fx en liter mælk, en pose havregryn, en hel melon): en kvart, en halv, en hel — ikke 2 og 3.
  - Drikkevarer (ml uden styk-vægt, eller en stor karton): ekstra hurtigvalg i glas (ca. 200 ml: et halvt, 1, 2 glas) og i tår (ca. 30 ml: 1, 3, 5, 10 tår).
  - En ret bygget af flere varer logges i portioner: en kvart, en halv, 1 portion, 2 portioner, 3 portioner.
- "Eller skriv selv": et felt til antal gram/milliliter (eller antal portioner med komma, fx 1,5, for portionsvarer), plus felter til antal styk (kun rigtige styk), antal glas og antal tår (kun drikkevarer). Knappen viser kalorierne for det skrevne, fx "Log 218 kcal".
- Links: "Annullér" og "Ret varen, fx et forkert tal" (åbner varens fulde formular direkte herfra, og man kommer tilbage til mængde-valget med de nye tal).
- Måltidet gemmes med navn, mængde i navnet (fx "Letmælk (500 milliliter)"), kalorier og næringsstoffer.

### Min plan (vises kun når der er sat en målvægt)
- Ét kort med hele planen mod målvægten: "Du er 0,4 kg foran planen", hvad planen sagde man burde veje den dag, man sidst vejede sig, og hvornår det næste skridt på 5 kg nås, skrevet som måned og år ("Dit næste skridt er 90 kg. Holder du planen, når du det omkring november 2026").
- **Planen er låst.** Den bygger på det forbrug, appen målte den dag planen startede (`planStartBurn` i `src/stores/data.js`), plus den træning planen regner med. Den tegnes IKKE om, når der kommer nye vejninger. Før blev hele kurven regnet forfra med det nyeste forbrug, så "foran/bagud" kunne springe fra 2 kg foran til 2 kg bagud på en uge, uden at vægten flyttede sig — og det at tabe sig hurtigere hævede forbruget og gjorde en "bagud". Nu flytter "foran/bagud" sig kun med ens egen vægt. Ændres dagsmål eller træning under "Mine mål", regnes kurven om fra samme startdag. Vil man have en ny plan på de nyeste tal, er der et link "Lav en ny plan fra i dag" bag forklaringen; det nulstiller også hygge-kontoen og spørger først.
- **Sammenlignes på vejedagen.** "Foran/bagud" regnes på den dag, man sidst vejede sig, ikke i dag. Ellers ville planen gå videre ned hver dag mellem to vejninger, og man ville glide "bagud" uden grund.
- **Næste skridt på 5 kg** med måned: "Dit næste skridt er 90 kg. Holder du planen, når du det omkring november." Regnes fra den laveste vejning siden planens start, så det ikke skifter frem og tilbage med vægtens udsving. Se `planNextStep`.
- **Målvægten som et spænd af år:** "Fortsætter du som nu, når du 65 kg et sted mellem 2028 og 2030." Regnet på vægtens tempo siden planens start (`trend` i `src/lib/burn.js`), som rummer det, man faktisk spiser og træner, og at det går langsommere, jo lettere man bliver (`paceArrival` i `src/lib/plan.js`). Spændet er tempoet ±2 gange dets usikkerhed. Hvorfor ikke en måned: de sidste kilo går så langsomt, at 0,05 kg om ugen i tempoet i dag flytter datoen et år; på hendes tal sprang en måneds-dato mellem 2028 og 2034 i løbet af oktober. Spændet snævrer selv ind, efterhånden som der kommer flere vejninger. Vises først 4 uger efter planens start. Se `goalRange`.
- Under det fire ting, der kan krydses af: ugens minutter ("180 af 225 min denne uge", plus hvad der er ekstra), dagens træning ("30 af 45 min"), dagens kalorier, og om der er vejet inden for et døgn.
- **Dagens træning får flueben fra et helt pas** (80 % af passets længde, fx 36 af 45 minutter). En kortere dag får ikke flueben, men minutterne tæller stadig med i ugen.
- **Hvor hårdt.** Kortet siger det som en prøve, man kan lave uden udstyr: man skal kunne sige en kort sætning, men ikke synge. Er alderen skrevet ind under "Mine mål", står der også en puls: 70 til 85 procent af 220 minus alderen, afrundet til nærmeste 5 (fx 135 til 165 for en på 27). Se `pulseZone()` i `src/lib/activityKcal.js`.
- **Hygge-kontoen er sit eget kort på FORSIDEN** (`TreatBank.vue`), ikke inde i plan-kortet. Det er den, man kigger på hver dag. Sammenfoldet viser overskriften saldoen ("hygge-konto  +495 kcal").
- **Hygge-kontoen vises fra dag ét**, også når den står på nul — ellers ved man ikke, at den findes. Første dag står der "Kontoen begynder i morgen".
- **Hygge-kontoen.** Planen giver hver dag dagsmålet plus hyggedagens tillæg, og forventer seks timers bevægelse om ugen. Spises der mindre, eller bevæges der mere, lægger forskellen sig på kontoen: "+1.240 kcal vundet" og "det er 3,6 dage hurtigere mod målet". Delt op i mad og bevægelse. Er tallet negativt, er der brugt af fremtiden. Mad-siden springer dage uden logning over, for en dag uden tal er ukendt, ikke en dag uden mad; bevægelse tælles på alle dage, for en dag uden kryds er en dag uden træning.
- **Forklaringerne ligger bag linket "hvordan virker planen?"** nederst på kortet, så tallene står rene. Bag det: hvor hårdt timen skal være med puls, hvad en time Beat Saber og en gåtur er værd, pladsen i planen (fridag og hyggedag), at planen er låst og hvad den bygger på, at hygge-kontoen og "foran/bagud" måler to forskellige ting, og hvorfor der ikke står en dato for selve målvægten. Linket husker selv, om det var åbent.
- Nederst en linje om, at fridagen og hyggedagen ER regnet med i planen. Det er med vilje: en kurve, der kun holder på perfekte uger, ville sige "du er bagud" hver eneste uge.
- Hyggedagen koster to ting i kurven: maden op til 2500, OG den time bevægelse, man realistisk ikke får lavet til et bryllup. Begge dele er betalt på forhånd.
- Har man ikke startet planen endnu, står der en knap "Start planen i dag". Den gemmer dagens dato og dagens vægt som planens nulpunkt.
- Kurven regner dag for dag og tager højde for, at forbrændingen falder med cirka 13 kcal pr. tabt kilo, og at dagsmålet har en bund på 1200. Derfor går de sidste kilo langsommere end de første. Se `src/lib/plan.js`.
- **Træningen lægges oveni ved start.** Det målte forbrug kender kun den bevægelse, der var logget, før planen startede. Forskellen mellem planens træning og den bevægelse, der faktisk var i måleperioden, lægges oveni planens forbrug (`planBasisWith`). Den gamle grønne linje med en anden dato "målt på tallene alene" (`planMeasured`) er fjernet: med en låst plan er der kun én kurve. Satsen for bevægelse ligger i `src/lib/activityKcal.js` og er NETTO, altså ud over hvad man ville brænde siddende.
- **Alt, der sammenligner med planen, bruger samme kurve.** Plan-kortet, "hvis jeg spiser", "hvad koster hvad" og forhåndsvisningerne under "Mine mål" går alle gennem `planCurveFor`, så de ikke regner på hver sit grundlag. Før glemte "hvad koster hvad" et fast dagsmål og skrev "når aldrig målet" ud for det hele.
- Kræver to kolonner i databasen, `plan_start_on` og `plan_start_kg` — se bunden af `sql/schema.sql`.

### Forslag (vises kun når det er relevant — starter foldet sammen)
Kortet starter lukket, og overskriften bærer selv pointen: "forslag — 21 g fibre bagud". Så fylder det én linje, indtil man trykker. Et sammenfoldet korts nøgletal vises med klassen `card-head-note` inde i overskriften.
- Når protein eller fibre halter bagefter dagens kalorier (dagen er godt i gang, og andelen af målet ligger klart under andelen af kalorierne), ELLER når man samlet er bagud fra de sidste 7 dage, vises et kort med:
  - En forklaring: "Protein halter bagefter. Du mangler X g i dag (og er Y g bagud fra de sidste dage) og har Z kcal tilbage i dag." Eller: "Protein haltede de sidste dage. Du er Y g bagud i alt, spis lidt ekstra i dag, så hentes noget af det."
  - Op til 3 konkrete portioner fra ens egen madliste med meget af det manglende for få kalorier, hver med mængde, "+X g protein", kalorier og en "Log"-knap (logges med ét tryk).
  - Op til 2 ideer, der ikke er på listen endnu (ca.-tal), med "Tilføj og log".
  - En note, hvis kun nogle af dagens måltider har tal for næringsstoffet.
  - Et link "Ikke i dag", der skjuler kortet resten af dagen.

### Bevægelse
- **Fra 8. december 2026 er der intet ugemål.** Kortet viser, hvad der er lavet ("72 min denne uge"), og under overskriften står "Træning er ikke et krav. Alt, hvad du laver, er ekstra." En prik er fyldt, når der var bevægelse den dag. Punkterne herunder om ugens mål, "et helt pas" og halve prikker gælder ikke længere; resten gør.
- **Slags med eget tal:** Cirkeltræning er en fast knap og tæller halvanden gang den almindelige sats pr. minut (selvskrevet "cirkeltræning" tæller på samme måde). En ren gåtur med km regnes ud fra distancen. Står der flere slags på samme dag, bruges den almindelige sats. Se `kcalForMovement` i `src/lib/activityKcal.js`.
- **Urets aktive kcal** kan skrives på en dag (valgfrit felt). Står der et tal, bruger hygge-kontoen det for den dag. Planens grundlag regnes altid på satserne. Kræver kolonnen `kcal` på `movement` — se bunden af `sql/schema.sql`. Uden kolonnen gemmes almindelige dage stadig, fordi `kcal` kun sendes med, når der er et tal.
- (Før) **Målet kommer fra planen, hvis der er lagt en.** Så er ugens mål passets længde gange antal dage, fx 5 × 45 = 225 minutter. Uden en plan er det 5 × 30 = 150. Ét sted i koden afgør det, `movementGoal` i `src/stores/data.js`, så bevægelses-kortet, plan-kortet og statistik-kortet aldrig siger forskellige ting.
- **Ét træning er ét træning.** Appen kan ikke vide, hvor mange kalorier netop dét træning kostede, så der bruges ÉN sats for al bevægelse, og slagsen er kun en etiket. Før havde hver slags sin egen sats, så en gåtur på 50 minutter blev til "0,76 træning" og en time badminton til "0,71" — en præcision, der ikke findes. Intensitet står nu som en instruktion (gå 5,5 km/t, hold pulsen i zonen), ikke som en måling. Det ægte kalorietal kommer fra `estimateBurn`, som regner baglæns fra vægt og logning.
- **Ugen tælles i MINUTTER** mod ét mål ("180 af 225 min — 45 min tilbage"). Hvert minut tæller, så en halv time på en travl dag tæller som en halv time: ikke som et helt pas, og ikke som ingenting. Alt over målet står som ekstra ("målet er nået, og 40 min er ekstra 🎉") og giver ekstra i hygge-kontoen. Planen regner på samme måde, minutter om ugen gange én sats. Se `moveWeek` i `src/stores/data.js`.
- **Et helt pas** (80 % af passets længde) bruges kun til prikken på dagen og fluebenet på plan-kortet.
- Tidligere forsøg: ~~ugen i "timer" regnet ud fra kalorier pr. slags~~ (en gåtur blev til "0,76 træning") og ~~ugen i hele pas~~ ("3 af 5 træninger"), hvor 30 minutter enten talte som nul eller, med en lavere grænse, som et helt pas. Begge var forkerte.
- **Prikkerne er knapper.** Tryk på en dag for at se og rette, hvad der blev lavet dén dag, uden at gå i kalenderen. Der står så "Du ser på mandag" med et link tilbage til i dag. Fremtidige dage kan ikke vælges.
- Under overskriften står målet altid: "Målet er ca. 45 min, 5 gange om ugen."
- Ugen som syv prikker (Ma–Sø): fyldt = et helt pas den dag, halv = noget, men mindre, tom = intet, markering af i dag, fremtidige dage svage.
- Er dagen ikke sat: knapper for slags (Gåtur, VR-spil, Cykel, Badminton, Andet). Vælges "Andet", kommer et tekstfelt "hvad lavede du? fx svømning". Knapper for minutter (15, 30, 45, 60) og et felt "eller skriv antal minutter" med Gem. Under: "Alle minutter tæller med i ugens 225, også en kort tur, og alt over målet giver ekstra i hygge-kontoen."
- Er dagen sat: "45 min badminton i dag ✓" (eller "30 min VR-spil i dag — tæller med i ugens minutter") med links "en tur mere", "ret" og "fjern".
- **"en tur mere" lægger minutter TIL dagen i stedet for at erstatte dem**, så en time delt op i to gange 30 minutter bliver til 60 og ikke 30. Er slagsen en anden, gemmes begge ("vr og gang"), og satsen bliver gennemsnittet af dem. Samme slags to gange giver ikke "gang og gang".
- **En træning uden slags regnes som planens egen slags**, ikke som den langsomste. Ellers mistede man en tredjedel af træningen, fordi man glemte at trykke på en knap.
- Slagsen er kun en tekst. Bevægelsen lægger IKKE kalorier oveni dagens mål (med vilje).

### Dagens måltider
- Liste over alt logget i dag: navn (inkl. mængde), en lille linje med protein/kulhydrat/fedt/fibre hvis kendt, kalorier, og en slet-knap (med bekræftelse).
- Tom tilstand: "Du har ikke logget noget i dag endnu."

### Statistik (forsiden)
- Fire tal, to og to: ugens gennemsnit i kcal/dag (farves når ugen samlet ligger over budgettet), procent af vejen mod målvægten med en lille bjælke (eller bare den nuværende vægt, hvis der ikke er en målvægt), kg tabt i alt og ugens bevægelse i minutter ("180 / 225 min").
- Der var før en "Hvor aktiv var du i dag?" pr. dag, som gav ekstra plads i dagens mål. Den er fjernet: bevægelse tælles i minutter på bevægelses-kortet og lægges ikke oveni målet. Gamle valg ligger stadig i `dayActivity`, men bruges ikke.
- Knap: "Marker i dag som hyggedag" / "🎉 I dag er en hyggedag". En hyggedag får en beroligende tekst i kalenderen og et flag på dagen.
- En markeret hyggedag tæller med i hygge-kontoen og i ugens tal som alle andre dage. På hygge-kontoens kort står det, der lå over målet, på sin egen linje ("hyggedage −1.600 kcal") og i en lilla boks: ét mærke pr. hyggedag ("24. dec. · 1.600 over", eller "ikke logget"), de seks nyeste, og en linje med summen, hvad det er i dage, og hvad kontoen ville stå i uden hyggedagene. Er kontoen kun i minus på grund af hyggedage, er tallet lilla med teksten "brugt på hyggedage" i stedet for gult "brugt forud". En markeret dag under målet tæller som alle andre dage.

### Protein og fibre over tid (nederst på plan-fanen)
- En lille tabel: protein og fibre for "denne uge" og "denne måned": "X g bagud" / "X g foran" / "på målet", og under hvert tal "fået af forventet" i gram. Regnet på de dage, der er logget mad, og kun på måltider, der har tal.
- En kort forklaring af, hvad "bagud" betyder, og at man kan spise lidt ekstra af det de næste dage.

### Vægt
- Seneste vægt stort, med "vejet i dag / i går / dato".
- "Siden sidste uge: −0,4 kg" (mod den nærmeste vejning mindst 7 dage tilbage). Før der er nok vejninger: en note om det.
- Fremskridt: "Du har tabt X kg, Y % af vejen til Z kg", en bjælke fra startvægt til målvægt.
- Påmindelse kun efter to dage uden vejning: "Du har ikke vejet dig siden mandag d. 14. september ⚖️". Efter en vejning i dag: "Vejet i dag ✓".
- Knapper: "Vej nu" (et felt til kg, komma virker; kan også rette dagens vægt) og "Tidligere vejning" (dato + kg, til at efterregistrere).
- Under "Vej nu" står linket "Vej tre gange", fordi de fleste badevægte viser forskellige tal alt efter hvor man står på pladen. Det åbner to ekstra felter, og appen gemmer midtertallet: ét tal er tallet selv, to giver gennemsnittet, tre giver det midterste. Udregningen ligger i `src/lib/weighing.js`.
- Står der allerede en vejning på den valgte dato under "Tidligere vejning", vises tallet med et "Slet vejningen"-link. Det fjerner vejningen både lokalt og på serveren. Bruges fx når en vejning er taget på en fremmed vægt og derfor ikke kan sammenlignes med de andre.

### Mine mål
- Dagligt mål i kcal med "ret". Ved rettelse vælger man "Fast tal" eller "Regn det ud for mig" (hvor mange kg om ugen man vil tabe). Med det automatiske valg regner appen dagsmålet ud fra det målte forbrug hver mandag, gældende ugen ud, aldrig under 1200 kcal. Er forbruget ikke sikkert nok endnu (for få vejninger), gælder det faste tal, og en note forklarer det. Noter forklarer regnestykket ("dit forbrug mandag 1.700 minus 300").
- Ugentligt budget (dagsmål × 7).
- Dit forbrug: "ca. 1.700 kcal/dag, målt over de sidste 14 uger ud fra din logning og vægt. Tal ældre end 3 måneder tæller mindre og mindre". Følger med hver dag, men én vejning flytter det højst 50 kcal. Planen bruger ikke dette tal, men det, der blev målt, da planen startede. Plus hvad dagsmålet så betyder: "du spiser ca. 300 mindre, end du forbrænder, det svarer til ca. 0,27 kg om ugen". Advarer hvis målet ligger over forbruget. Nævner hvis dage i perioden ikke er logget.
- Protein, kulhydrat og fedt pr. dag i gram, hver med "ret". Standard er 25/45/30 % af kalorierne. Er der skrevet en fedtprocent på Krop-fanen, regnes protein i stedet ud fra kroppen (2 g pr. kg fedtfri vægt), fedt er stadig 30 %, og kulhydrat får resten. En note forklarer, hvad der gælder (og at man kan slette sit eget tal for at gå tilbage).
- Fibre pr. dag med "ret". Standard regnes ud fra køn, vægt, højde og alder (3 g pr. 239 kcal man forbrænder, mindst 25 g for kvinder / 35 g for mænd). Noten viser regnestykket eller beder om krops-tal.
- Målvægt i kg med "ret"/"sæt".
- Vejning: "et par gange om ugen" (kun tekst).
- Fast notifikation: til/fra. Slået til viser telefonen en fast, lydløs notifikation med "1.240 / 1.500 kcal, 260 tilbage i dag", der opdateres ved hvert måltid. Kræver tilladelse; en besked forklarer, hvis den mangler.

---

## Fane 2: Plan
Alt om hvor det bærer hen, samlet ét sted. Øverst det store tal: hvor mange kg der er tabt indtil nu. Derunder plan-kortet, vægtudviklingen med graf og tabel, hvad koster hvad, hvis jeg spiser, forventet tid til målet (eller "dine krops-tal"), mine mål, og nederst protein og fibre over tid. Man vejer sig på forsiden, så vægt-kortet står ikke her.

## Fane 3: Krop
Kroppen ud over vægten. Når man styrketræner, kan vægten stå stille, mens fedtet går ned og musklerne holder på mere vand. Et målebånd viser det, vægten skjuler. Øverst det store tal: hvor mange cm taljen er blevet mindre siden første måling ("−2,5 cm om taljen siden 1. november"). Er taljen ikke blevet mindre, står bare det seneste taljemål, så et lille hop op ikke står med kæmpe skrift.

### Målebånd
- Fire steder: talje, hofte, lår og overarm. Man behøver ikke måle dem alle; tomme felter gemmes bare ikke. Én måling pr. dag, ligesom vejningerne.
- Det seneste mål pr. sted og ændringen siden første måling. Talje og hofte bliver grønne, når de falder. Lår og overarm farves ikke, for de kan blive større af muskler.
- Vægten i samme periode står under ("Vægten i samme periode: −0,4 kg") — det er pointen: står vægten stille, mens taljen falder, sker der noget alligevel. Vægten er vejningen tættest på dagen for første og seneste måling, højst tre dage væk.
- Påmindelse: under to uger siden sidst står "Næste gang: omkring <dato tre uger efter>". Efter to uger: "Det er 15 dage siden, du sidst målte dig. Tid til at måle igen 📏". Hver 2.-4. uge, fordi ændringen på en uge er mindre end det, man kan måle med et bånd.
- "Sådan måler du" (står åben første gang, indtil man selv lukker den): om morgenen før morgenmad, stå afslappet og ånd normalt ud, båndet vandret og tæt uden at trykke, samme side hver gang, og taljen to fingre under navlen, et FAST sted — ikke "der hvor det er bredest", for det sted flytter sig, når man taber sig.
- Formularen: dato (i dag som standard) og de fire felter, hver med en lille fast tekst om, hvor man måler: talje "to fingre under navlen", hofte "det bredeste sted rundt om numsen", lår "det bredeste sted, samme ben hver gang", overarm "midt mellem skulder og albue, armen afslappet ned langs siden". Vælges en dag, der allerede har en måling, hentes den ind og kan rettes eller slettes. Formularen husker det tastede som kladde, hvis den lukkes før "Gem" (man står jo med et målebånd og skifter måske app).

### Alle målinger
En tabel med alle målinger, nyeste øverst: dato, talje, hofte, lår, arm og vægten fra samme tid. Korte kolonne-navne og korte datoer ("23. nov"), så den kan være på en telefon.

### Fedtprocent og protein
- Fedtprocent fra et kropstjek, med vægten ved tjekket og datoen. Vægten er udfyldt med vejningen tættest på dagen, men kan rettes til tallet fra udskriften.
- Vægten uden fedt = vægten ved tjekket × (1 − fedtprocent). Den regnes ud fra vægten DEN dag, for det er den, fedtprocenten hører til: taber man fedt bagefter, falder fedtprocenten, men vægten uden fedt står nogenlunde stille.
- Protein-målet bliver 2 g pr. kg fedtfri vægt i stedet for 25 % af kalorierne. Så falder det ikke, når kalorie-målet falder — det er musklerne, der skal passes på. Med hendes tal: 46 % fedt ved 89,2 kg giver 48,2 kg uden fedt og 96 g protein.
- Har man selv sat et protein-mål under "Mine mål", vinder det, og kortet tilbyder "Brug 96 g i stedet".
- En note om, at tallet fra et kropstjek svinger flere procent med kroppens vand, og at man kan tage et nyt hver 2.-3. måned.
- Muskelmasse, væskebalance, knoglemasse, abdominalt fedt, metabolisk alder og hvilestofskifte fra kropstjekket bruges bevidst IKKE: de er enten skøn regnet ud af de samme målinger, ændrer ikke på hvad man skal spise, eller er dårligere end det målte forbrug, appen allerede har.

### Beskeder "til dig"
Står vægten stille i to uger, men er taljen mindst 1 cm mindre end ved en måling mindst to uger før, siger beskeden det i stedet for bare "vægten står stille" — og nævner, at muskler holder på vand, når man træner. Er taljen faldet, uden at vægten står stille, kommer en kort besked om det. Kræver en taljemåling højst tre uger gammel. Se `recentWaistDrop` i `src/lib/body.js`.

Kræver tabellen `body_measurements` og fire nye kolonner på `profiles` — se bunden af `sql/schema.sql`.

## Fane 4: Kalender

### Månedskalender
- Pile til forrige/næste måned (ikke frem i fremtiden), månedens navn.
- Uger fra mandag til søndag, plus en kolonne "uge".
- Hver dag viser dagens kalorier og farves i fire trin målt mod DAGENS eget budget: til og med budgettet (grøn), op til 100 over (lysegrøn), op til 200 over (gul), derover (rød). Dage uden mad er neutrale, fremtidige dage kan ikke trykkes. I dag er markeret.
- Et flag 🎉 på hyggedage og en prik på dage med bevægelse (alle minutter tæller).
- I uge-kolonnen: ugens samlede over/under mod budgettet for de dage, der er logget ("−1.200" / "+340").
- En forklaring af farver, bevægelsesprik og uge-tal.

### Åben dag (tryk på en dag)
- Dagens navn ("i går", "mandag d. 14. september"), evt. 🎉, og dagens samlede kalorier.
- De fire målere for protein/kulhydrat/fedt/fibre for den dag.
- Dagens måltider med næringsstof-linje, kalorier og slet-knap. Tom tilstand: "Intet mad logget denne dag."
- En støttende besked, hvis dagen var over målet ("Du spiste X kcal mere end dit mål. Det svarer ikke til at have ødelagt dit vægttab, din uge ser stadig fin ud.") eller var en hyggedag.
- Bevægelse for den dag (samme kort som på forsiden, med ugens prikker omkring den dag).
- Knap: "Marker som hyggedag" / "Fjern hyggedag".
- Et fuldt "Hvad har du spist?"-felt, der logger på DEN dag (med teksten "Tilføjer til mandag d. 14. september").

### Vægtudvikling
- Graf over alle vejninger over tid (linje med punkter) og en vandret linje for målvægten. "94,3 kg nu" i hjørnet.
- Milepæle: en række med hele kg-trin ned mod målet, hvor de nåede er markeret.
- Tom tilstand: "Vej dig et par gange, så tegner grafen din udvikling her."
- Linket "vis alle tal i en tabel" bytter grafen ud med en tabel, og valget huskes i browseren, så tabellen står der igen næste gang: én række pr. vejning med dato, vægt og ændringen siden den forrige vejning, nyeste øverst. Er der lagt en plan, kommer der en kolonne mere med, hvad planen sagde man skulle veje den dag. Vejninger fra før planen blev sat viser en streg.
- I tabel-visningen står også "kopiér til regneark". Den lægger tabellen på udklipsholderen med tabulator mellem felterne og komma som decimaltegn, så den kan sættes direkte ind i Excel eller Google Sheets.

### Forventet tid til målet
- En tekst, der regner ud, hvornår målvægten nås med det nuværende dagsmål: ud fra det målte forbrug, hvis det findes, ellers ud fra kroppen (højde, alder, køn, aktivitetsniveau) og indtaget. Kan også sige, hvor vægten vil gå i stå ("du når ned omkring 78 kg om ca. 9 måneder, derefter står vægten stille, fordi man forbrænder mindre, når man bliver lettere").
- Link "tilføj dine krops-tal" / "ret dine tal": en formular med højde (cm), alder, køn (Kvinde/Mand) og generelt aktivitetsniveau (Stillesiddende, Let aktiv, Moderat, Meget aktiv). Tallene bruges også til fiber-målet og til ekstra plads på aktive dage.

---

## Fane 5: Mad (madlisten)

- Knapper øverst: "Tilføj" (ny vare) og "Byg en ret".
- Søgefelt og filtre: Alle, Retter, Portioner, Stk, Gram, Milliliter.
- Liste over alle varer: navn, "ret af 4 varer" for retter, næringsstof-linje (protein/kulhydrat/fedt/fibre pr. 100 g eller pr. portion), kalorie-tekst ("263 kcal / 100 gram", "94 kcal/styk", "775 kcal"), knapper "Ret" og slet (med bekræftelse; allerede loggede måltider ændres ikke).
- Link til at hente nye varer fra standardlisten, hvis der er kommet nogen, man ikke har.
- Nederst: ens email og "Log ud".

### Formular til en vare (ny eller ret)
- Skan stregkode (udfylder felterne fra Open Food Facts), viser koden hvis der er en.
- Navn.
- "Tallene gælder for": 1 portion / 1 styk / 100 gram / 100 milliliter.
- Kalorier (pr. portion / pr. styk / pr. 100 g eller ml).
- Valgfrit: vægt pr. styk eller pr. hel/portion (ikke hele pakken), med hint.
- Hjælpetekst med det, appen har regnet ud.
- Protein, kulhydrat, fedt og fibre i gram (valgfrit), på samme grundlag som kalorierne.
- Annullér / Gem.

### Kladder: formularen husker, hvad der er tastet
- Formularen til en vare og "byg en ret" gemmer løbende, hvad der er tastet. Lukkes formularen, før der er trykket "Gem" (skift af fane, appen lukket, Annullér), står det der igen næste gang, med teksten "Udfyldt med det, du tastede sidst" og et link "start forfra".
- En ny vare og en ny ret har hver én kladde. En eksisterende vare eller ret, der rettes, har sin egen. Kladden slettes, når der gemmes, eller når man trykker "start forfra", og en kladde ældre end en uge smides væk.
- Åbnes formularen til noget andet (en anden skannet vare, et andet navn fra søgningen), hentes kladden ikke ind af sig selv. Så står der "Du var i gang med "Müsli"" og et link "hent den".
- Kladderne ligger kun i browseren (`localStorage`, nøgler med `foodie.draft.`), ligesom de foldede kort. Se `src/lib/drafts.js`.

### Byg en ret af flere varer
- Navn på retten.
- Tilføj varer ved at søge i madlisten eller skanne stregkoden på hver vare. Almindelige råvarer (løg, gulerod, hakket oksekød) foreslås fra Fødevaredatabasen (DTU) med tal pr. 100 gram. Findes varen ikke, kan den oprettes med tal fra etiketten undervejs.
- For hver vare: mængde i den enhed varen har (gram, milliliter, styk med "1 styk ≈ 13 gram", eller portioner), kalorier for mængden, fjern-knap.
- **Har varen både en vægt og en styk-vægt, kan man skifte mellem styk og gram** med to knapper ved feltet, og mængden regnes om (2 styk à 45 gram bliver til 90 gram). En skannet vare starter i gram, for dens styk-vægt er bare etikettens portion, og til en ret vejer man. Æg, rugbrød og retter starter i styk.
- **"ret varen"** under hver vare åbner varens formular inde i retten, fx for at rette et forkert tal fra skanningen eller fjerne styk-vægten. Rettelsen gemmes også på varen i madlisten, og ingrediensen får de nye tal med det samme, med samme mængde.
- Valgfrit: færdig rets vægt i gram (hvis den fx koger ind) og antal portioner.
- Opsummering: hele rettens kalorier og næringsstoffer, og hvordan retten gemmes (pr. 100 g med "1 portion ≈ 296 gram ≈ 420 kcal", eller pr. portion hvis vægten ikke kendes). Hints hvis noget mangler.
- Retten gemmes som én vare i madlisten og kan logges i portioner (kvart/halv/hel osv.) eller gram. Ingredienserne huskes, så retten kan rettes igen.

---

## Uden for appen

- Et lille tal på app-ikonet: dagens kalorier (når appen er installeret på hjemmeskærmen).
- Den faste notifikation (se "Mine mål"), der opdateres ved hvert måltid.

## Regler bag tallene (kort, så designeren ved hvad der skal forklares)

- Kalorie-målet er enten et fast tal eller regnet automatisk pr. uge ud fra det målte forbrug.
- Det målte forbrug = det man spiser i snit + det man taber (1 kg ≈ 7.700 kcal), regnet med en tendenslinje gennem stort set alle vejninger, så en enkelt skæv vejning ikke vælter tallet. De seneste 3 måneder tæller fuldt; ældre tal tæller mindre og mindre og er ude efter 6 måneder, dels fordi en lettere krop forbrænder mindre, dels så tallet ikke hopper den dag en gammel vejning falder ud. De første to uger efter man begynder at logge tæller ikke med (mest vand). Kræver mindst tre vejninger over to uger; "sikkert" efter otte vejninger over tre uger. Før var det 4 uger uden vægtning, og så kunne tallet hoppe 250 kcal på tre dage.
- Bevægelse og aktivitetsniveau er to forskellige ting: bevægelse er et kryds (minutter og slags) uden effekt på målet; aktivitetsniveau (stillesiddende … meget aktiv) giver ekstra plads i dagens mål ud fra kropsvægten.
- Protein og fibre regnes kun på måltider, der har tal, så gamle varer uden tal ikke ligner "0 g".
- Alle enheder skrives helt ud (gram, milliliter, styk), og tal skrives med dansk komma.
