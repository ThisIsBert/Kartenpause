# Kartenpause

Kartenpause ist eine Zeichenoberfläche für geografische Objekte auf einer Basiskarte. Historische oder thematische Pixelkarten lassen sich mit dem Werkzeug **Georeferenzieren** als Vorlage zuweisen. Die automatische Anpassung sucht eine passende Kartenprojektion und ergänzt bei Bedarf eine Thin-Plate-Spline-Korrektur (TPS).

## Lokal starten

Unter Windows genügt ein Doppelklick auf `Start-Kartenpause.cmd`. Das Skript installiert bei Bedarf die Abhängigkeiten und öffnet die Anwendung im Browser. Das Konsolenfenster während der Nutzung offen lassen; Strg+C beendet den Server.

Voraussetzung ist Node.js 24 oder neuer.

```powershell
npm.cmd install
npm.cmd run dev
```

Vite zeigt anschließend die lokale Adresse an. Ein Produktions-Build entsteht mit `npm.cmd run build` im Verzeichnis `dist/`.

## Sprache und Einstellungen

Der Button **Einstellungen** oben rechts öffnet die Sprachauswahl **Deutsch / English**. Beim ersten Start gilt die erste unterstützte Sprache aus der Browser-Sprachliste; bei anderen Sprachen wird Englisch verwendet. Eine manuelle Wahl wird lokal in diesem Browser gespeichert und hat anschließend Vorrang. Der Wechsel wirkt sofort und erhält Zeichnungen, Namen, Kartenausschnitt und laufende Bearbeitungen. Falls der Browser lokalen Speicher sperrt, gilt die Auswahl bis zum nächsten Laden der Seite.

Die englischen Texte stehen zentral in `src/i18n/en.json`. Die deutschen Originaltexte dienen als Schlüssel. Platzhalter wie `{0}` und `{1}` müssen bei Anpassungen erhalten bleiben. `src/i18n.js` bindet feste Beschriftungen sowie dynamische Meldungen an die Sprachwahl an. Die Ortssuche fragt Namen in der gewählten Sprache ab; eigene Objektnamen werden nicht übersetzt.

`npm.cmd run test:i18n` prüft Spracherkennung, gespeicherte Auswahl, gesperrten Speicher, sofortige Textaktualisierung und vollständige Platzhalter.

## Geodaten suchen

Das Lupensymbol in der Werkzeugleiste öffnet eine eigene Suchkarte im aktuellen Kartenausschnitt. Die Zeichnung und ihre Ansicht bleiben erhalten. Ab drei Zeichen erscheinen nach einer kurzen Tipp-Pause Ortsvorschläge; Pfeil ab führt zur Trefferliste, Enter wählt einen Treffer. Alternativ auf die Suchkarte klicken. Die Objektliste enthält Objekte in der Nähe und umgebende Gebiete, etwa Verwaltungsgrenzen.

Ein Objekt anklicken, um seine Geometrie orange in der Vorschau zu sehen. Sobald die vollständige Form geladen ist, erscheint direkt neben dem Objektnamen **Auswählen**. Damit wird sie für die Übernahme vorgemerkt; ausgewählte Objekte erscheinen grün und können einzeln aus der Liste entfernt werden. Weitere Suchen behalten diese Auswahl. Bereits geladene Formen bleiben bis zum Schließen der Suche im Speicher. **Fertig** übernimmt alle ausgewählten Objekte als einen rückgängig machbaren Schritt und öffnet das Auswahlwerkzeug. **Abbrechen** verwirft nur die Suchauswahl. Bei einer gefüllten Auswahl muss vor einem Werkzeugwechsel Fertig oder Abbrechen gewählt werden. Es gibt hier keinen separaten GeoJSON-Export; übernommenen Objekten stehen die normalen Bearbeitungs- und Exportwerkzeuge zur Verfügung.

Mehrteilige Geometrien und Löcher bleiben erhalten. Namen, OSM-Eigenschaften, Herkunft und ursprüngliche OSM-ID werden mitgeführt. Bereits vorhandene OSM-IDs werden nicht erneut importiert. Große Relationen zeigen zunächst nur ihre gestrichelte Ausdehnung; daneben erscheint in der Objektliste **Jetzt laden**, anschließend **Auswählen**. Während Suche, Laden und Verarbeitung erscheint der Ladecursor. Statusmeldungen unterscheiden Download, Zusammensetzen, Prüfung und Kartendarstellung; die Worker-Verarbeitung zeigt zusätzlich die vergangene Zeit. Laden und Umwandlung lassen sich abbrechen. Fehlgeschlagene oder unvollständige Antworten werden nicht importiert.

Große Multipolygone werden im Worker über einen Endpunktindex zusammengesetzt. Ein räumlicher Index für die Außenränder beschleunigt die Zuordnung der Löcher, ohne Koordinaten zu vereinfachen. Mehrdeutige Verbindungen verwenden weiterhin den allgemeinen OSM-Konverter. Die Konvertierung wird nach zwei Minuten mit einem Hinweis beendet, statt unbegrenzt ohne Rückmeldung zu warten. `npm.cmd run test:geodata` prüft die Ringzuordnung, Geometrieerhaltung und den Umgang mit unvollständigen Daten.

Die Ortssuche verwendet [Photon](https://github.com/komoot/photon) mit 450 ms Tipp-Pause, höchstens einer neuen Suchanfrage pro Sekunde und einem begrenzten Sitzungscache. Überholte Anfragen werden abgebrochen. Objektlisten und vollständige Formen kommen von Overpass; beide Dienste benötigen Internet. Die öffentlichen Dienste garantieren keine Verfügbarkeit. Für andere Installationen lassen sich die Endpunkte beim Build über `VITE_PHOTON_URL` und `VITE_OVERPASS_URL` ersetzen. Der öffentliche Nominatim-Dienst wird nicht für Autovervollständigung verwendet. Die Daten unterliegen der [OpenStreetMap-Attribution und ODbL](https://www.openstreetmap.org/copyright).

## Manuell nachzeichnen

Im Werkzeug **Georeferenzieren** beginnt **Punktpaar** die Punktaufnahme: Der erste Klick wählt den Bildpunkt links im Originalbild oder, nach der ersten Anpassung, direkt auf der sichtbaren überlagerten Pixelkarte rechts. Der zweite Klick setzt den entsprechenden Punkt auf der Basiskarte. Die geteilte Ansicht bleibt erhalten. Nach einem ersten Klick auf die Überlagerung wird diese für den zweiten Klick vorübergehend ausgeblendet; Esc oder **Punktaufnahme abbrechen** stellt sie wieder her. Weitere Punktpaare lassen sich mit der bisherigen Ausrichtung erfassen; **Anpassen** berechnet anschließend die neue Ausrichtung. Bis dahin ist das Speichern der Kartenanpassung gesperrt. Cursor und Referenzmarkierungen haben eine freie Mitte, damit das Kartendetail sichtbar bleibt.

Die neue Standard-Basiskarte **OSM · Referenzkarte** ist für Georeferenzierung und Nachzeichnen reduziert: einheitlich helles Land, hellblaue Wasserflächen mit klaren Uferlinien, kräftige blaue Flüsse und Wasserläufe sowie dunkle Staatsgrenzen. Umstrittene Grenzabschnitte erscheinen gestrichelt. Straßen, Gebäude, Gelände, Landnutzung, POIs und untergeordnete Verwaltungsgrenzen sind ausgeblendet. Ortsnamen bleiben erhalten; Gewässernamen ergänzen die Orientierung. Namen folgen nach Möglichkeit der gewählten Sprache, sonst dem lokalen Namen. Kleine Orte und Wasserläufe erscheinen entsprechend der verfügbaren Daten beim Hineinzoomen.

Die Vektorkacheln und Schriftzeichen kommen von [OpenFreeMap](https://openfreemap.org/quick_start/) mit OpenStreetMap-/OpenMapTiles-Daten, ohne API-Schlüssel. Die Karte benötigt Internet und WebGL. Bei Ladeproblemen erscheint ein Hinweis neben der Basiskartenauswahl; OpenStreetMap bleibt als Alternative auswählbar. Der eigene Stil steht in `src/maps/reference-style.js`. Magnetisches Nachzeichnen, Farbpipette und Zauberstab lesen ausschließlich den gerenderten Kartenhintergrund, ohne Zeichnungen oder Pixelkarten darüber. Gespeicherte Projekte mit einer inzwischen entfernten Basiskarte wechseln beim Laden zur Referenzkarte; neue Projekte verwenden ebenfalls die Referenzkarte.

Die Anwendung startet direkt mit der Zeichenfläche; eine Pixelkarte ist optional. Links wählst du ein Werkzeug über sein Icon (mit Tooltip), rechts erscheinen Anleitung und Einstellungen. Die Objektliste und Objektbearbeitung gehören zum Werkzeug **Auswahl**. Beim Werkzeugwechsel beginnt die rechte Spalte wieder oben. Nachlaufende Scrollereignisse aus der Werkzeugspalte werden beim Übergang auf die Karte abgefangen. Die rechte Spalte lässt sich am Trennstreifen ziehen oder nach Fokussierung mit den Pfeiltasten verstellen.

Oben stehen Basiskarte, Sichtbarkeit, Deckkraft und Pixelschärfe der Pixelkarte sowie **Auf Inhalt zoomen**, **Rückgängig** und **Wiederholen**. **Georeferenzieren** öffnet innerhalb derselben Oberfläche Originalbild und Basiskarte nebeneinander. **Fertig** oder ein Zeichenwerkzeug führt zurück. **Abbrechen** nimmt Änderungen an der Georeferenzierung seit dem Öffnen des Werkzeugs zurück. Fertig und Abbrechen stehen am Ende der Werkzeugspalte. Bereits vorhandene Zeichnungen und ihr Kartenausschnitt bleiben erhalten. Begonnene Formen und Vorschauen müssen vor einem Werkzeugwechsel ausdrücklich abgeschlossen oder verworfen werden; ein Hinweis erklärt den erforderlichen Schritt.

**Import / Export** in der linken Leiste öffnet das Laden und Speichern von GeoJSON. Die Kartenanpassung wird separat im Werkzeug **Georeferenzieren** gespeichert.

- **Punkt:** einmal auf die Karte klicken.
- **Linie / Polygon / geschwungene Formen:** Stützpunkte durch einzelne Klicks setzen, mit **Enter** oder **Fertig** abschließen. Polygone schließen sich automatisch. **Esc** verwirft die begonnene Form.
- **Bearbeiten:** Objekt auf der Karte oder in der Objektliste auswählen. Die kleinen quadratischen Stützpunkte lassen sich direkt ziehen; auch eine **+**-Markierung kann in einem Zug gedrückt und an die gewünschte Position gezogen werden. Ein einfacher Klick auf **+** fügt einen Punkt an Ort und Stelle hinzu, auch auf der schließenden Polygonkante. Die unsichtbare Trefferfläche ist größer als das sichtbare Symbol. Nicht ausgewählte Stützpunkte zeigen den normalen Pfeil, ausgewählte die Verschiebehand.
- **Bézierkurven:** Geschwungene Linien und Flächen haben runde Anfasser mit blauen Hilfslinien, auch an gekrümmten Lochrändern und Teilflächen. An offenen Endpunkten gibt es jeweils nur einen Anfasser. Ziehen verändert die Tangentenrichtung und die Länge auf dieser Seite; am glatten Stützpunkt dreht der gegenüberliegende Anfasser mit und behält seine Länge. **Alt/Option + Ziehen** entkoppelt die Richtungen für eine Ecke, die danach unabhängig bearbeitbar bleibt. **Umschalt + Ziehen** rastet den Winkel in 45°-Schritten ein. Einen Eckpunkt auswählen und **Anfasser ausrichten** wählen, um den Übergang wieder zu glätten. Stützpunkte verschieben ihre eigenen Anfasser mit; andere Stützpunkte und deren Anfasser bleiben fest. **+** unterteilt die Kurve ohne Formänderung. Bestehende Kurven behalten beim Einstieg ihre Form; GeoJSON speichert die Anfasser für die Weiterarbeit, Rückgängig/Wiederholen umfasst jede Ziehbewegung.
- **Löschen:** Stützpunkt auswählen und **Entf** drücken oder den entsprechenden Button nutzen. Ohne ausgewählten Stützpunkt löscht Entf das ausgewählte Objekt. Die Mindestanzahl von Punkten bleibt erhalten.
- **Sichtbarkeit:** In der Objektliste blendet das Auge neben dem Mülleimer ein Objekt einschließlich seiner Bearbeitungsgriffe aus oder wieder ein. Ausgeblendete Objekte bleiben in der Liste und sind weiterhin im GeoJSON-Export enthalten. Die Sichtbarkeit gilt für die aktuelle Sitzung.
- **Rückgängig / Wiederholen:** Buttons oder **Strg+Z / Strg+Umschalt+Z** (auch Strg+Y). Während des Zeichnens entfernt Rückgängig den letzten Punkt.
- **Kopieren:** ausgewähltes Objekt über den Kopierenbutton oder **Strg+C** als einzelnes GeoJSON-Feature in die Zwischenablage übernehmen. In Textfeldern bleibt das normale Kopieren erhalten.
- **Speichern:** alle fertigen Objekte als GeoJSON-FeatureCollection herunterladen (WGS84, Koordinatenfolge Längengrad/Breitengrad). Bei genau einem benannten Objekt lautet der Dateivorschlag `Objektname.geojson`, sonst `kartenpause.geojson`. Ungültige Dateinamenszeichen werden ersetzt. Eine begonnene Form muss zuvor abgeschlossen oder abgebrochen werden.

GeoJSON kennt keine Kurven: Geschwungene Formen werden mit 32 Teilstücken pro Segment exportiert. Werkzeugtyp, Name und ursprüngliche Stützpunkte stehen zusätzlich in den Feature-Eigenschaften. Die Zeichnung liegt während der Bearbeitung im Arbeitsspeicher; vor dem Schließen exportieren. Die bestehende Georeferenzierungs-Projektdatei speichert weiterhin die Kartenanpassung, die Zeichnung wird separat als GeoJSON gespeichert.

## Magnetisch zwischen Ankern nachzeichnen

### GeoJSON laden und vorhandenen Linien und Flächenrändern folgen

Der Zeichenmodus ist auch ohne Pixelkarte verfügbar. Unter **Import / Export → Datei laden** eine `.geojson`-/`.json`-Datei auswählen oder **Aus Zwischenablage** beziehungsweise **Strg+V** verwenden (außerhalb von Textfeldern). Der Import ergänzt die Zeichnung, zoomt auf die importierten Objekte und lässt sich als ein Schritt rückgängig machen. Unterstützt werden FeatureCollections, Features und Geometrien in WGS84 (Längengrad/Breitengrad). MultiPolygone bleiben einschließlich ihrer Löcher ein Objekt; MultiPoints, MultiLineStrings und GeometryCollections bleiben ebenfalls jeweils ein bearbeitbares Objekt. Getrennte Abschnitte bleiben getrennt; der Import erfindet keine Verbindungen. Namen und zusätzliche Feature-Eigenschaften bleiben erhalten; IDs werden neu vergeben. Höhenwerte werden nicht bearbeitet. Exportierte Kurven werden anhand ihrer GeoJSON-Kontur als fein aufgelöste Linien/Polygone geladen. Fehlerhafte Daten werden mit einer Meldung abgelehnt, ohne Teile zu importieren.

Im magnetischen Werkzeug **Verlauf übernehmen aus → Linien und Flächenränder** wählen. Klicks innerhalb von 16 Bildschirmpixeln rasten an der nächsten Kante ein. Zwischen Punkten an verbundenen Kanten wird der kürzeste Kantenweg vorgeschlagen, auch über umgekehrt orientierte Teilstücke einer mehrteiligen Linie hinweg. Für längere Bögen oder eine bestimmte Abzweigung Zwischenpunkte setzen. Ohne passende verbundene Kanten wird gerade verbunden. Weiterklicken übernimmt die Vorschau und setzt fort; Alt korrigiert den letzten Vorschauabschnitt. Vorhandene Zwischenstützpunkte bleiben ohne Glättung erhalten. Geschwungene Quellen verwenden dieselbe fein aufgelöste Kontur wie Anzeige und Export.

Auch bei **Randabschnitt ersetzen** lässt sich diese Quelle auswählen, bevor auf **Magnetisch** umgeschaltet wird. Hier werden andere Linien und Flächen als Quelle verwendet. Die festen Endpunkte müssen nicht auf der Vorlage liegen: Gerade Verbindungsstücke erhalten ihre exakte Position. Das Ergebnis ist eine unabhängige Kopie, keine dauerhafte topologische Verknüpfung: Spätere Bearbeitung oder Vereinfachung nur eines Objekts kann die Deckungsgleichheit wieder aufheben.

### Pixelkarte als Quelle

Für schwer erkennbare Grenzen ist **Magnetisch nachzeichnen** das bevorzugte Werkzeug:

1. Optional **Farbpipette** aktivieren und auf ein typisches Pixel der gewünschten Grenze klicken. Die Pixellupe zeigt die Originalpixel achtfach und ohne Glättung. Dieser Klick nimmt nur die Farbe auf und setzt keinen Anker. Eine kleine Farbtoleranz bevorzugt sehr ähnliche Farben, eine größere lässt stärkere Farbabweichungen zu. **Farbe löschen** schaltet zurück zur reinen Kontrastsuche.
2. Einen Startanker auf die Bildlinie setzen und ein Stück weiter den nächsten Anker anklicken. Die Suche läuft im Hintergrund auf den unverkleinerten Originalpixeln – unabhängig von Kartenzoom, Deckkraft, Basiskarte und bereits gezeichneten Objekten.
3. Den orange gestrichelten Vorschlag prüfen. Ein Klick weiter hinter dem Endanker übernimmt ihn und sucht sofort den nächsten Abschnitt. Ein Klick zurück in den bisherigen Abschnitt ersetzt den noch unbestätigten Endanker (Korrektur). Deutliches seitliches Weiterklicken am Abschnittsende erlaubt auch scharfe Richtungswechsel. **Alt+Klick** erzwingt eine Korrektur, **Umschalt+Klick** das Fortsetzen. **Abschnitt übernehmen** und **Enter** bleiben verfügbar. **Vorschau verwerfen** entfernt nur den Vorschlag. Während die Suche noch läuft, ersetzt ein weiterer Klick den Suchendpunkt; noch nicht sichtbare Ergebnisse werden nicht automatisch bestätigt.
4. Weitere Abschnitte bestätigen. **Fertig** beendet die Linie. Für eine Fläche **Polygon schließen** wählen: Der Klick übernimmt eine offene Vorschau, ermittelt die Strecke zum Anfangsstützpunkt und übernimmt auch diese direkt. Das fertige Polygon entsteht ohne weitere Bestätigung.

Der **Suchraum** wird in Originalpixeln angegeben und begrenzt seitliche Umwege zwischen den Ankern. Bei Kreuzungen helfen die Farbvorgabe und ein Anker unmittelbar hinter der Kreuzung. Ein großer Suchraum erlaubt stärkere Biegungen, kann aber andere Bildlinien einschließen. Größere Abschnitte müssen durch zusätzliche Anker unterteilt werden, statt für die Suche Bilddetails durch Herunterskalieren zu verlieren.

**Linientreue** und **Lücken überbrücken** steuern getrennt das Folgen und das Überbrücken: Die Suche versucht zuerst ausschließlich einen zusammenhängenden, anhand von Kontrast und gegebenenfalls Pipettenfarbe erkannten Verlauf. Damit behalten sichtbare Schleifen Vorrang vor kurzen Abkürzungen über den Hintergrund. Hohe Linientreue bevorzugt innerhalb der erkannten Verläufe die deutlicher passende Linie auch bei längeren Umwegen; Standard sind 80 %. Erst wenn kein durchgehender Weg gefunden wird, ist eine zweite Suche mit Lücken erlaubt. **Lücken überbrücken** begrenzt dabei jede einzelne zusammenhängende Unterbrechung auf die eingestellte Weglänge (Standard 8 Pixel, **0 / Aus** verbietet Überbrückungen). Der Zähler beginnt erst wieder neu, wenn eine passende Linie erreicht ist. Überbrückungen bleiben teuer; die Vorschau meldet ihre Anzahl und die längste Lücke. Transparente Bildbereiche bleiben unpassierbar.

Beide Pixelangaben gelten bei der Pixelkarte in Originalpixeln, bei der Basiskarte in Kartenpixeln der aktuellen Zoomstufe. Der Suchraum ist der Abstand von der **Geraden zwischen den Ankern**: Er muss eine ganze Windung einschließen. Ein kleiner Suchraum kann sie abschneiden. Farbtoleranz steuert ausschließlich die aufgenommenen Pipettenfarben; ohne Farbvorgabe zählt der Bildkontrast. Beim Folgen vorhandener Vektoren sind diese Bildregler ausgeblendet. An Kreuzungen, bei sehr schwachem Kontrast oder zu langen Lücken bleiben Zwischenanker und die Vorschauprüfung nötig.

Für eine Grenze zwischen zwei Farbflächen ohne Umrisslinie mit **Farbpipette** die erste Fläche und mit **Zweite Farbpipette** die gegenüberliegende Fläche aufnehmen. Sobald beide Farben gesetzt sind, sucht das Werkzeug nach ihrem Übergang statt nach einem abgesetzten Strich. Die Reihenfolge der Farben spielt keine Rolle. Die Farbtoleranz gilt für beide Flächen; **Zweite Farbe löschen** schaltet zurück zur Liniensuche. Nahezu identische Farben werden als ungeeignet gemeldet.

Während des Zeichnens entfernt **Rückgängig** zunächst die Vorschau, anschließend jeweils den letzten bestätigten Abschnitt beziehungsweise den Startanker. **Esc / Abbrechen** verwirft die ganze noch nicht abgeschlossene magnetische Zeichnung. Fertige Ergebnisse sind normale Linien oder Polygone mit frei bearbeitbaren Stützpunkten und lassen sich wie manuelle Objekte kopieren und exportieren.

Unter der Deckkraft steht zusätzlich **Vorlage ohne Glättung anzeigen** zur Verfügung. Damit wird die weiche Pixelinterpolation bei der Anzeige abgeschaltet: Beim Vergrößern erscheinen Pixel kantiger statt weich ineinander überzugehen. Das erzeugt keine zusätzlichen Bilddetails und verändert weder Erkennung noch Export. Die Erkennung arbeitet unabhängig davon direkt auf den Originalpixeln. Die Zuordnung zur Basiskarte berücksichtigt sowohl Projektion und Drehung als auch TPS-Korrekturen. Bei nicht eindeutig erkennbaren Grenzen bleibt die Vorschau eine Entscheidungshilfe; gleichfarbige Kreuzungen können zusätzliche Anker erfordern.

## Zauberstab und Flächenauswahl

Unter **Erkennung** stehen **Klassisch: Farbähnlichkeit** (weiterhin Standard) und **Intelligent: Fläche erkennen** zur Wahl. Der intelligente Prototyp erkennt zuerst eine zusammenhängende Farbregion auf vereinfachten Bilddaten und verfeinert anschließend ihren Rand auf Originalpixeln. Dünne Schrift, Flüsse und Straßen werden nach Möglichkeit überbrückt; dauerhaft andere Flächenfarben begrenzen die Auswahl. **Empfindlichkeit** steuert die erlaubte Farbabweichung. Getrennte Inseln lassen sich mit **hinzufügen** ergänzen. Pinsel, Rückgängig/Wiederholen, Löcher und MultiPolygon-Export funktionieren in beiden Modi.

Die Erkennung arbeitet lokal im Worker, ohne KI, Netzwerkdienst oder zusätzliche Runtime-Abhängigkeit. Sehr kleine andersfarbige Gebiete können weiterhin wie grafische Überlagerungen wirken; breite Beschriftungen und besonders schmale Gebiete benötigen gegebenenfalls Pinselkorrekturen. [Technischer Aufbau, Grenzen und Debugansichten](docs/intelligent-wand.md).

Im intelligenten Modus behält **hinzufügen** die ursprüngliche Flächenfarbe und lernt passende Nuancen hinzu. Dafür genau in den fehlenden Seitenarm oder die gleichfarbige Insel klicken; diese Ergänzung verfolgt die Originalpixel auch unterhalb der groben Rasterauflösung. Deutlich andere Farben werden mit einer Meldung abgelehnt. **Auswahl ersetzen** oder **Auswahl leeren** startet eine neue Farbreferenz. Rückgängig/Wiederholen nimmt auch die gelernten Nuancen zurück bzw. stellt sie wieder her. Für eine gemeinsame Auswahl unterschiedlicher Farben bleibt der klassische Modus verfügbar.

Für den klassischen Modus gilt:

**Zauberstab / Fläche auswählen** aktivieren und in eine Farbfläche klicken. Standardmäßig werden alle ähnlich gefärbten Originalpixel im Bild ausgewählt, auch auf getrennten Inseln. **Nur zusammenhängende Fläche** beschränkt die Auswahl auf die mit dem angeklickten Pixel über Kanten verbundene Fläche. Transparente Bildbereiche bleiben ausgeschlossen. Die Farbtoleranz verwendet den wahrnehmungsbezogenen CIELAB-Farbraum: niedrige Werte wählen sehr ähnliche Farben, höhere erlauben stärkere Farb- und Helligkeitsnuancen. Der Vergleich bleibt an die angeklickte Farbe gebunden und wandert nicht schrittweise in andere Farben weiter.

Die Vorschau und die mit **Fertig** übernommene Fläche ersetzen Pixeltreppen automatisch durch gerade Segmente mit sinnvoll verteilten Stützpunkten. Markante Ecken bleiben fest; die Kontur darf höchstens 0,75 Pixel des verwendeten Arbeitsrasters vom Pixelrand abweichen. Beim klassischen Zauberstab entspricht dies 0,75 Quellpixeln. Die intelligente Auswahl reduziert große Bilder für ihre erste Flächenerkennung: Bei beispielsweise vier Quellpixeln pro Arbeitsraster-Zelle beträgt die Grenze drei Quellpixel. Eckenerkennung und Glättung berücksichtigen diese Auflösung gemeinsam, damit grobe Rasterstufen nicht als echte Ecken festgehalten werden. Präzises intelligentes Abziehen und Ergänzungen mit bereits gelernter Farbe arbeiten in Originalauflösung; eine vorhandene gröbere Auswahl behält ihren Maßstab. Bei der Basiskarte beziehen sich Quellpixel auf den aufgenommenen Kartenausschnitt. Sehr kleine Inseln und Löcher bleiben unverändert. Neue Kreuzungen oder eine veränderte Zuordnung von Löchern und Teilflächen schwächen die Glättung an den betroffenen Rändern ab, nötigenfalls bis zum ursprünglichen Pixelrand. Die Berechnung läuft im Hintergrund. Die ausgewählten Pixel, ihre Anzahl und die Rückgängig-Schritte bleiben exakt erhalten; der Regler **Vereinfachen und glätten** kann die übernommene Form anschließend zusätzlich vergröbern.

- **Auswahl ersetzen / hinzufügen / abziehen:** per Zauberstab weitere Bereiche auswählen oder entfernen.
- **Pinsel hinzufügen / entfernen:** unabhängig von Farben malen, mit einstellbarem Durchmesser in Originalpixeln. Dabei zeigt ein grüner beziehungsweise roter Umriss die Pinselgröße. Zum Verschieben der Karte zurück auf einen Zauberstab-Modus wechseln.
- Toleranz und Zusammenhängend-Option gelten nur für den **nächsten Klick**. Bestehende Auswahl und Pinselkorrekturen bleiben unverändert. Beispielsweise zunächst mit hoher Toleranz auswählen, dann mit niedriger Toleranz im Modus **hinzufügen / abziehen** nachkorrigieren.
- **Rückgängig / Wiederholen** wirkt während der Auswahl auf die einzelnen Auswahl- und Pinselaktionen. Der Verlauf ist abhängig von der Bildgröße auf höchstens zwölf Schritte begrenzt.
- **Fertig / Enter** übernimmt sämtliche Teilflächen als **ein gemeinsames Objekt** (GeoJSON-MultiPolygon bei mehreren Teilflächen, sonst Polygon). Löcher bleiben Innenringe. Jede Teilfläche und jeder Lochrand ist mit denselben Stützpunktwerkzeugen bearbeitbar; Kopieren, Löschen und Rückgängig behandeln das gesamte Objekt gemeinsam.

### Fertige Objekte weiterbearbeiten

Nach Auswahl eines Objekts stehen zusätzliche Bearbeitungsmodi zur Verfügung. Das Original bleibt bis **Fertig** unverändert; **Abbrechen / Esc** bricht ab. Übernehmen ersetzt dasselbe Objekt mit gleichem Namen und gleicher ID und lässt sich in einem Schritt rückgängig machen. Die normalen Zeichenwerkzeuge und der Export sind währenddessen gesperrt.

- **Fläche weiterbearbeiten:** Die aktuelle Polygonform (einschließlich manueller Änderungen, Teilflächen und Löcher) wird wieder zur Zauberstab-Auswahl. Standardmäßig ist **Hinzufügen** aktiv; Abziehen und die beiden Korrekturpinsel funktionieren wie gewohnt. Die Umwandlung in Originalpixel kann kleine Konturänderungen verursachen. Eine leere Auswahl lässt sich nicht übernehmen; zum vollständigen Entfernen bitte das Objekt löschen. Flächen außerhalb der Vorlage oder ohne eindeutige Rückprojektion werden nicht stillschweigend abgeschnitten, sondern mit Hinweis abgelehnt; dafür den Randabschnitt-Modus nutzen.
- **Randabschnitt ersetzen:** Anfang **A** und Ende **B** auf demselben Außenrand, Lochrand oder derselben Linie anklicken, auch zwischen Stützpunkten. Bei geschlossenen Rändern wird automatisch der kürzere Randweg ersetzt, unabhängig von der Klickreihenfolge. Der alte Abschnitt wird rot gestrichelt angezeigt. Von A aus den Ersatz zeichnen, anschließend B anklicken oder **Mit Endpunkt B verbinden**. Der Umschalter **Manuell / Magnetisch** gilt nur innerhalb dieses Bearbeitungsmodus. Bestätigte Teilstücke bleiben bei einem Wechsel erhalten. Beim Methodenwechsel muss eine offene magnetische Vorschau zuerst bestätigt oder verworfen werden. **Mit Endpunkt B verbinden** übernimmt dagegen die vorhandene Vorschau und anschließend den neu berechneten Anschluss an B automatisch. Die gesamte Randänderung wird erst mit **Fertig** gespeichert. **Teilstück zurück** korrigiert die Zeichnung, **A und B neu wählen** startet die Abschnittswahl neu. Die fertige Ersatzfläche wird blau hinterlegt. Nach Abschluss prüft ein Hintergrundprozess Polygonüberschneidungen und die Zuordnung der Löcher; die erste gefundene Problemstelle erhält eine rote Markierung mit Erklärung. Erst bei gültiger Geometrie ist Übernehmen möglich. Magnetische Hin-und-zurück-Sporne an Teilstückübergängen werden vor der Stützpunkterzeugung entfernt; echte Kreuzungen werden nicht stillschweigend beseitigt. Kurven werden für diesen Modus in ihre fein aufgelösten geraden Segmente umgewandelt; ihre bisherige dargestellte Kontur bleibt die Ausgangsform.

### Wasserfläche abziehen

Ein flächiges Objekt auswählen und neben **Fläche weiterbearbeiten** und **Randabschnitt ersetzen** auf **Wasserfläche abziehen** klicken. **Nur Meer** zieht Meeresflächen ab; **Alle Wasserflächen** berücksichtigt zusätzlich Seen und als Flächen erfasste Flüsse. Inseln, verbleibende Teilflächen und vorhandene Löcher bleiben erhalten. Die Vorschau wird erst mit **Fertig** in dasselbe Objekt übernommen; Name, ID und Eigenschaften bleiben erhalten. **Abbrechen / Esc** beendet auch laufende Downloads und Berechnungen. Die Änderung lässt sich in einem Schritt rückgängig machen. Bei vollständig im Wasser liegenden Objekten ist die Übernahme gesperrt; das Objekt kann bei Bedarf regulär gelöscht werden.

Die Küstenauflösung wird automatisch aus der gesamten Objektausdehnung bestimmt, unabhängig von Kartenzoom, sichtbarem Ausschnitt, Basiskarte und Pixelvorlage. Die längste Seite umfasst ungefähr zwei bis vier Vektorkacheln (1024–2048 Kartenpixel), begrenzt auf die verfügbaren Zoomstufen bis 14. Kleine Objekte erhalten dadurch feinere Küsten als große. Die angezeigte Meterangabe beschreibt das ungefähre Kartendetail am Mittelpunkt, keine garantierte Vermessungsgenauigkeit. Die vereinfachten Vektordaten können sehr kleine Gewässer oder Inseln bei großen Objekten auslassen; reine Flusslinien werden nicht künstlich verbreitert. Meer entspricht der [OpenMapTiles-Klasse `ocean`](https://openmaptiles.org/schema/#water).

Die Wasserpolygone kommen wie die Referenzkarte von [OpenFreeMap](https://openfreemap.org/) mit OpenStreetMap-/OpenMapTiles-Daten; Internet ist erforderlich. Alle benötigten Kacheln werden geladen, überlappende Kachelränder vor dem Abzug vereinigt und die Geometrie im Worker geprüft. Bei fehlenden Kacheln, ungültigen Wasserdaten oder einer Zeitüberschreitung bleibt das Original erhalten. `npm.cmd run test:trace` enthält Tests für Größenskalierung, Wasserarten, Kachelüberlappungen, Inseln, Löcher und Fehlerfälle.

### Geometrie vereinfachen und glätten

Objekt auswählen und **Vereinfachen und glätten** nach rechts ziehen. Die Vorschau entfernt entbehrliche Stützpunkte und glättet kleine Unebenheiten; bei Linien bleiben die Endpunkte fest. Mit zunehmender Stärke werden außerdem kleine abgetrennte Teilflächen entfernt und kleine Löcher gefüllt. Die größte Teilfläche bleibt immer erhalten. Vorschau und Zähler zeigen Stützpunkte, Teilflächen und Löcher vorher/nachher. Kleine echte Inseln können genauso entfallen wie Erkennungsflecken: daher vor dem Übernehmen prüfen. Neue Überschneidungen oder ein Verlust der Zuordnung verbleibender Löcher schwächen die Konturvereinfachung nur an den beteiligten Rändern ab. Bereits vorhandene unveränderte Randkontakte blockieren nicht die Bearbeitung anderer Teilflächen.

Der Regler berechnet immer aus der unveränderten Ausgangsform: Zurückziehen schwächt die Wirkung ab, **0** stellt die Ausgangsform wieder her, einschließlich entfernter Inseln und Löcher. Die Stärke wächst nichtlinear und verwendet eine gemeinsame Größenskala für das Objekt. Bei Stärke s (0 bis 1) liegt die Flächenschwelle bei 0,1 % × s⁴ der ursprünglichen gesamten gefüllten Fläche; Konturen verwenden eine Toleranz von (0,02 × s² + 0,18 × s⁴) der gesamten Boundingbox-Diagonale vor der Geometrieprüfung. Beide Größen werden in der Kartenprojektion bestimmt. Die Prozentangabe bezeichnet die Stärke, nicht den Anteil entfernter Punkte. **Fertig** speichert die Änderung als einen rückgängig machbaren Schritt; **Abbrechen** bricht ab. Während der Vorschau sind Punktbearbeitung und Export gesperrt. Einzelpunkte benötigen keine Vereinfachung.

Die Vereinfachung läuft in einem Hintergrundprozess. Der Regler bleibt währenddessen bedienbar: Neue Werte brechen veraltete Aufträge ab; **Abbrechen** beendet auch laufende Berechnungen. Zauberstab, magnetische Suche und Vereinfachung zeigen während ihrer Berechnung den System-Mauszeiger mit Beschäftigungsanzeige (unter Windows Pfeil mit Ladekreis). Bei Objekten über 1.000 Stützpunkten werden nur räumlich ausgedünnte Griffe im sichtbaren Kartenausschnitt angezeigt, maximal etwa 600. Zum Bearbeiten einzelner Punkte hineinzoomen und gegebenenfalls die Karte verschieben. Die Geometrie und der Export enthalten weiterhin alle Punkte.
- **Esc / Abbrechen** verwirft die noch nicht übernommene Auswahl. Die Übernahme lässt sich anschließend als Ganzes rückgängig machen.

Auswahl und Umrissberechnung laufen im Hintergrund auf der Originalauflösung. Die Flächenauswahl unterstützt Vorlagen bis 25 Millionen Pixel; extrem kleinteilige Auswahlen werden mit einem Hinweis abgelehnt, statt Inseln oder Löcher stillschweigend wegzulassen.

## Struktur

- `index.html` enthält die semantische Oberfläche.
- `src/main.js` verbindet Oberfläche, Karten und Projektdateien.
- `src/geo/geo-fit.js` berechnet die robuste Ähnlichkeits- und affine Transformation.
- `src/geo/automatic-fit.js` vergleicht die Modelle per Kreuzvalidierung.
- `src/geo/adaptive-mesh.js` verfeinert das sichtbare Dreiecksnetz.
- `src/geo/projection-search.js` optimiert freie Projektionsparameter.
- `src/geo/thin-plate-spline.js` korrigiert lokale Restabweichungen auf Grundlage des besten Projektionsmodells.
- `src/styles.css` enthält das Layout und die Kartendarstellung.
- `src/drawing/` enthält Zeichenwerkzeuge, Stützpunktbearbeitung und GeoJSON-Geometrien.
- `src/geodata/` enthält die Suchoberfläche, Photon-/Overpass-Abfragen und die Geometrieumwandlung im Worker (integriert aus dem Ablauf von Ich-Will-Geodaten).
- `tests/` enthält portable End-to-End- und Zoom-Regressionstests.

## Testen und veröffentlichen

```powershell
npm.cmd run test:ui
npm.cmd run build
```

GitHub Actions prüft jeden Push und Pull Request. Pushes auf `main` bauen die Anwendung und veröffentlichen `dist/` über GitHub Pages.

## Automatische Anpassung

**Anpassen** erkennt die Projektion der Vorlage automatisch. Bei bekannter Projektion lässt sie sich im Auswahlfeld vorgeben. Ein Eintrag mit „variabel“ beschränkt die Suche auf eine Projektionsfamilie. Die Software bestimmt deren Parameter aus den Punkten. Die Berechnung läuft in einem Web Worker. **Suche abbrechen** behält die bisherige Ausrichtung bei.

- Ab drei aktiven Punktpaaren vergleicht Kartenpause feste Projektionen mit Verschiebung, Drehung und einheitlichem Maßstab. Zum Angebot gehören auch Miller, Eckert VI, Lambert CEA und Gall-Peters.
- Ab vier Punkten kommen affine Anpassungen für feste Projektionen hinzu. Sie gleichen unterschiedliche Maßstäbe in beiden Achsen und Scherung aus. Ebenfalls ab vier Punkten beginnt die Suche nach freien Projektionsparametern. Ab sechs Punkten kombiniert Kartenpause diese Suche mit der affinen Anpassung.

**Lokale Entzerrung** lässt sich unabhängig von der Projektion wählen. **Anpassen** wendet beide Einstellungen an.

- **Automatisch** prüft ab sechs gut verteilten Punkten und mehr als einem halben Pixel globalem Restfehler eine Thin-Plate-Spline-Korrektur (TPS). Für die vier besten globalen Modelle und gegebenenfalls das beste Modell mit fester Projektion vergleicht Kartenpause fünf Glättungen von λ = 0,1 (stark geglättet) bis 0,00000001 (praktisch passpunktgenau).
- **Passpunktgenau** bindet die Vorlage an alle aktiven Punkte (λ = 0,00000001). Das eignet sich zum Beispiel für eindeutig identifizierte Gebäude auf einem verzerrten Stadtplan. Falsch gesetzte Punkte verziehen dabei auch die Umgebung. Mindestens sechs gut verteilte Punkte sind erforderlich. Bei instabiler Berechnung oder erkannten Faltungen erscheint eine Fehlermeldung.
- **Aus** verwendet nur die globale Ausrichtung.

Über das **×** am Originalbild lässt sich die linke Ansicht schließen. **Originalbild anzeigen** öffnet sie wieder. Beim Ändern der Fit-Häkchen oder Löschen einzelner Punkte bleiben die Überlagerung und die Abweichungen der übrigen Punkte sichtbar. Sie beziehen sich bis zum nächsten **Anpassen** auf die bisherige Ausrichtung. Weitere Punkte lassen sich direkt in der Überlagerung setzen.

### Gewässerabgleich ausprobieren

Unter **Karte/Vorlage einpassen** eine gespeicherte Georeferenzierung laden oder mindestens drei Punktpaare setzen. Vor **Anpassen** bei **Gewässerabgleich · experimentell** die in der Vorlage erkennbaren Merkmale auswählen. Für Germania und Limes2 bieten sich **Flüsse** an, für Australien **Küsten**. **Seeufer** lassen sich unabhängig davon auswählen. Ohne Haken bleibt die bisherige Anpassung aktiv.

Mit Gewässerabgleich lädt die App für den ungefähren Bildausschnitt Vektorkacheln von OpenFreeMap (OpenMapTiles, © OpenStreetMap-Mitwirkende). Anbieter sehen die angefragten Kacheln. Bild und Passpunkte werden lokal verarbeitet. Bei fehlenden Daten oder unzureichender Übereinstimmung zeigt die App einen Hinweis und verwendet die Anpassung aus den manuellen Punkten.

Die Suche vergleicht plausible Projektionen anhand schmaler dunkler oder blauer Linien und der Farbübergänge am Ufer. **Lokale Entzerrung · Aus** beschränkt den Abgleich auf die Projektionswahl. Bei **Automatisch** prüft die App zusätzlich geglättete TPS-Varianten mit bis zu 96 automatisch erkannten Stützpunkten. Bei **Passpunktgenau** müssen die manuellen Fit-Punkte weiterhin getroffen werden. Ein Teil der Gewässerabschnitte bleibt bei der Suche nach Stützpunkten ausgespart und dient zum Vergleich der Ergebnisse. Der Abgleich kann sich bei historischen Ufern, nahe gelegenen Straßen oder ähnlichen Farben irren.

Für **Küsten** schätzt die App die typische Meeresfarbe aus Bildproben auf der Wasserseite. Wenn sich diese Farbe ausreichend vom Land unterscheidet, prüft sie den Übergang in drei Abständen quer zur Küste. Das hilft auch bei weißem Meer und schwach schattiertem Land. Bei wechselnden Wasserfarben oder schwacher Trennung bleibt der allgemeine Kantenvergleich aktiv. Im Landesinneren können weitere manuelle Passpunkte nötig sein.

Nach einem erfolgreichen Abgleich wechselt die Schaltfläche unter **Anpassen** zwischen beiden Ergebnissen. **Speichern** übernimmt die gerade angezeigte Variante. Die zusätzlichen Stützpunkte bleiben getrennt von der manuellen Liste und werden bei jedem neuen Abgleich neu ermittelt. Kontrollpunkte ohne Fit-Haken fließen auch hier nicht in die Suche ein. Die Kreuzvalidierung der ursprünglichen Passpunktanpassung ist in der Vergleichsansicht ohne Gewässerabgleich sichtbar.

### Genauigkeit einschätzen

Die **Kreuzvalidierung** zeigt den quadratischen Mittelwert (RMS) der Vorhersagefehler in Pixeln des Originalbilds. Kartenpause lässt bis einschließlich zwölf Punkte jeweils einzeln weg, bei größeren Punktzahlen in sechs Gruppen. In jeder Runde berechnet das Programm die Ausrichtung und gegebenenfalls die Projektionsparameter aus den verbleibenden Punkten neu. Bei TPS entspricht die Pixelangabe der Restabweichung in der Ebene der gewählten Projektion, umgerechnet mit dem linearen Teil der Anpassung.

Bei der Wahl der Entzerrung zählen Vorhersagen außerhalb der konvexen Hülle der jeweils übrigen Punkte mit einem Viertel des Gewichts. Einzelne sehr große Abweichungen werden für den Vergleich begrenzt. Die gewichtete Vorhersage muss sich um mehr als 0,1 Pixel verbessern. Unter den geeigneten Varianten zählt zusätzlich der Restfehler an den gesetzten Punkten mit dem Faktor 0,15. Bei fast gleichen Ergebnissen bevorzugt die Suche einfachere Modelle.

Der angezeigte RMS enthält alle ausgelassenen Punkte mit vollem Gewicht. Der Vergleich **ohne → mit Entzerrung** bezieht sich auf dieselbe Projektion. Der RMS kann steigen, wenn sich die Vorhersage im Inneren verbessert und am Rand verschlechtert. Sind einzelne Teilanpassungen instabil, kann bei manueller Entzerrung die Kreuzvalidierung fehlen. Ein kleiner Fehler an den gesetzten Punkten garantiert keine präzise Lage dazwischen. Für eine unabhängige Prüfung bei einigen gut verteilten Punkten den Haken **Fit** entfernen und neu anpassen. Diese Kontrollpunkte bleiben bei der Modellwahl und Korrektur vollständig außen vor.

Bei ungewöhnlichen Abweichungen die Zuordnung des genannten Punkts prüfen. Gerade bei spärlich belegten Bildecken können auch korrekt gesetzte Punkte schwer vorherzusagen sein. Zusätzliche Punkte am Rand und im Inneren helfen. Beim Zoomen wird das Dreiecksnetz der sichtbaren Vorlage je nach Krümmung verfeinert. Die Punktaufnahme verwendet dasselbe Netz.

Projektdateien der Versionen 1 bis 4 behalten beim Laden ihre gespeicherte Ausrichtung einschließlich der bisherigen Glättung. Neue Dateien ohne Gewässerabgleich verwenden Version 4. Ergebnisse mit Gewässerabgleich verwenden Version 5 und enthalten die zusätzlichen Stützpunkte, damit die Entzerrung beim Laden ohne erneute Suche verfügbar ist. Die Auswahl der lokalen Entzerrung wird getrennt von der berechneten Ausrichtung gespeichert. Fehlt diese Auswahl in einer älteren Datei, gilt **Automatisch** für die nächste Berechnung mit **Anpassen**.

## Testkarten

Die vorhandenen manuellen Testprojekte liegen unter [`examples/`](examples/). Jede Projektdatei enthält das Rasterbild und die Referenzpunkte, kann also direkt über „Laden“ geöffnet werden. Neue `*.georeferenzierung.json`-Dateien im Projektstamm bleiben standardmäßig ignoriert und werden nicht versehentlich veröffentlicht.

Die automatisierten Tests erzeugen zusätzlich eine vollständig synthetische Rasterkarte. Vor einer Weiterverwendung der eingebetteten Kartenbilder sind die jeweiligen Nutzungsrechte und Quellenhinweise zu prüfen.

Eine OSM-Relation als einzelnes GeoJSON-Feature mit MultiLineString oder GeometryCollection bleibt ein Objekt. Unabhängige Features werden nicht anhand gleicher Namen zusammengefasst.


### Randkorrektur ohne Neuzeichnen

Nach dem Verbinden mit B bleibt der Ersatzverlauf mit blauen Stützpunkten bearbeitbar, auch wenn die Prüfung ein Problem meldet. Punkte ziehen, mit **+** ergänzen oder auswählen und mit **Entf** beziehungsweise **Gewählten Ersatzstützpunkt löschen** entfernen. A und B bleiben fest. Nach jeder Änderung wird erneut geprüft; **Teilstück zurück** nimmt auch Punktkorrekturen zurück. Bei dichten Konturen hineinzoomen: Die Anzeige begrenzt die Zahl der Griffe, alle Koordinaten bleiben erhalten.

Die Kantennachzeichnung berechnet eingerastete Anker in Kartenkoordinaten und vermeidet dadurch Rückläufe durch Pixelrundung. Flächenlose Rückläufe werden automatisch bereinigt; es gibt keinen einzustellenden Detailgrad. Die Bereinigung verändert keine echten Schleifen anhand einer Größenheuristik. Bei Kreuzungen zeigt die Vorschau beide betroffenen Kanten und die Schnittstelle. JSTS prüft die Geometrie im Hintergrund und rekonstruiert bei Bedarf die eingeschlossenen Flächen nach der Even-odd-Füllregel. Eine dadurch entstehende Aufteilung in Teilflächen oder Löcher wird als Vorschlag angezeigt und erst nach **Bereinigung übernehmen** zur Übernahme freigegeben. Alternativ die erhaltenen Stützpunkte korrigieren. **Abbrechen** erhält das Original; nach **Fertig** stellt Rückgängig das Original wieder her.


### Magnetisch nachzeichnen auf der Basiskarte

Unter **Nachzeichnen → Magnetisch nachzeichnen → Verlauf übernehmen aus** steht zusätzlich **Basiskarte (aktuelle Zoomstufe)** zur Verfügung, auch ohne eingepasste Pixelkarte. Vor dem ersten Anker passend zoomen und die Kartenkacheln laden lassen. Zwischen zwei Ankern folgt die Pixelsuche erkennbaren Linien; Farbpipette, zweite Flächenfarbe, Vorschau, Rückgängig und GeoJSON-Export funktionieren wie bei der Pixelkarte.

Die Aufnahme enthält nur die Basiskarte, keine eigenen Zeichnungen oder Bildüberlagerungen. Während einer Zeichnung darf die Karte verschoben und gezoomt werden. Neue Abschnitte verwenden die aktuell sichtbaren Kartenpixel; bereits gezeichnete Abschnitte behalten ihre geografischen Positionen. Letzten Anker und neues Ziel im sichtbaren Ausschnitt halten und neu geladene Kacheln abwarten. Liegt der letzte Anker außerhalb, bleibt die Zeichnung erhalten und die Anwendung bittet um Verschieben oder Herauszoomen. Beschriftungen, Kreuzungen und gestrichelte Grenzen können die Suche ablenken; dort nähere Zwischenanker setzen und die Vorschau prüfen. Es werden keine Straßen- oder Gewässergeometrien vom Anbieter abgerufen. Fehlende Kartenkacheln und gesperrter Pixelzugriff werden gemeldet.
