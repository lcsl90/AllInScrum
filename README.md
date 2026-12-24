# AllInScrum

Realtime Planning Poker an einem virtuellen Pokertisch – ohne Registrierung, ohne Datenbank,
als einzelner Docker-Container.

## Funktionen

- **Sofort loslegen:** Name eingeben (optional ein Foto), Tisch eröffnen, Join-Code oder Link
  ans Team schicken. Name und Foto merkt sich der Browser in einem Cookie.
- **Profil bearbeiten** – Klicke auf dein Bild oder deine Initialen am Tisch, um deinen Namen
  zu ändern, ein Foto auszuwählen oder es zu entfernen. Nach dem Speichern sehen alle die
  Änderung sofort. Die Runde läuft weiter und deine Schätzung bleibt unverändert.
- **Unsichtbare Sessions:** Hinein kommt nur, wer den Code kennt. Wer zu viele falsche Codes
  probiert, wird für eine Minute gebremst.
- **Verdeckt schätzen:** Karten bleiben bis zum Aufdecken geheim – der Server schickt fremde
  Werte vorher gar nicht erst heraus. Wer unsicher ist, markiert seine Karte.
- **Signalkarten:** `?` (Story unklar) und die Kaffeetasse (Pause) liegen sofort für alle offen,
  damit das Team reagieren kann, ohne die Runde zu Ende zu spielen.
- **Zuschauen:** Wer nur moderiert (z. B. Scrum Master oder Product Owner), nimmt sich mit
  „Nur zuschauen" dauerhaft aus der Schätzung – bis er selbst wieder einsteigt.
- **Ergebnis:** echter Durchschnitt („Das Team hat im Schnitt 6,5 Storypoints gegeben.") und die
  nächstliegende Karte des Decks als Vorschlag. Die Karten liegen nach Wert gestapelt; wer nach
  dem Aufdecken umschwenkt, steht mit seiner neuen Karte einzeln da – die alte schaut darunter
  hervor. Bei Einigkeit gibt es Konfetti.
- **Scrum-Mentor:** Nach dem Aufdecken sagt er, was jetzt zu tun ist. Ist sich das Team uneinig,
  begründen zuerst die niedrigste, dann die höchste Schätzung ihre Karte; danach wird neu
  geschätzt, bis alle hinter einer Schätzung stehen. Wer gerade reden soll, sieht „Du bist dran".
- **Niemand hält auf:** Jeder am Tisch – auch wer nur zuschaut – kann eine Runde starten und
  aufdecken. Wer die Verbindung verliert, bevor er geschätzt hat, wird beim Aufdecken
  übersprungen. Zu zweit genügt es, wenn einer mitschätzt.
- **Admin-Rolle:** Der Ersteller lässt Abwesende eine Runde aussetzen oder nimmt sie ganz vom
  Tisch und kann die Rolle weitergeben. Ist der Admin länger getrennt, wandert sie automatisch
  weiter. Wer entfernt wurde, kann mit dem Join-Code als neuer Spieler wieder Platz nehmen.
- **Robust:** Nach einem Reload oder Verbindungsabbruch sitzt man wieder auf seinem Platz – mit
  seiner Karte. Mehrere Tabs desselben Spielers sind kein Problem.
- **Tische bleiben:** Ein Team kommt mit demselben Join-Code immer wieder an seinen Tisch – auch
  nach einem Neustart oder Update des Servers. Erst wenn vier Wochen lang niemand Platz genommen
  hat, wird er gelöscht.
- **Verlauf:** Links unten stehen die heutigen Schätzungen – Runde, Uhrzeit, Ergebnis und ob sich
  alle einig waren.
- **Referenzstory:** Der Admin hinterlegt eine bekannte Story mit ihren Punkten als Anker der
  Skala. Sie steht für alle als kleine Plakette unter den Handkarten.

## Schnellstart mit Docker

```bash
docker compose up --build
```

Danach läuft AllInScrum auf <http://localhost:41400>. Einen anderen Port wählt man mit
`HOST_PORT=8080 docker compose up --build`.

Ohne Compose:

```bash
docker build -t allinscrum .
docker run -p 41400:41400 allinscrum
```

Das Image enthält nur Node, den gebündelten Server und das gebaute Frontend (kein
`node_modules`), läuft als unprivilegierter Benutzer und bringt einen Healthcheck auf
`/healthz` mit. Die Tische liegen im Volume `/data`; Compose legt dafür das benannte Volume
`allinscrum-data` an. Ohne Compose ein Volume mitgeben, damit sie ein neues Image überstehen:
`docker run -p 41400:41400 -v allinscrum-data:/data allinscrum`.

## Konfiguration

Alle Werte sind optional und werden als Umgebungsvariablen gesetzt (siehe auch
[`docker-compose.yml`](docker-compose.yml)). Ungültige Werte verhindern den Start mit einer
klaren Fehlermeldung.

| Variable                  | Standard                        | Bedeutung                                                            |
| ------------------------- | ------------------------------- | -------------------------------------------------------------------- |
| `PORT`                    | `41400`                         | Port des HTTP- und WebSocket-Servers                                 |
| `HOST`                    | `0.0.0.0`                       | Adresse, an die der Server bindet                                    |
| `SESSION_RETENTION_DAYS`  | `28`                            | Tische, an denen so lange niemand Platz nimmt, werden gelöscht       |
| `ADMIN_HANDOVER_SECONDS`  | `30`                            | So lange darf der Admin getrennt sein, bevor die Rolle weiterwandert |
| `OFFLINE_REMOVAL_MINUTES` | `5`                             | So lange bleibt ein getrennter Spieler am Tisch sitzen               |
| `MAX_SESSIONS`            | `1000`                          | Obergrenze gleichzeitiger Sessions                                   |
| `MAX_PLAYERS_PER_SESSION` | `16`                            | Obergrenze Spieler pro Tisch                                         |
| `CARD_DECK`               | `0,1,2,3,5,8,13,21,34,?,coffee` | Kommagetrennte Karten; `coffee` erscheint als Kaffeetasse            |
| `TRUST_PROXY`             | `false`                         | Client-Adresse aus `X-Forwarded-For` lesen (nur hinter einem Proxy)  |
| `TLS_CERT_FILE`           | –                               | Zertifikat (PEM) – zusammen mit `TLS_KEY_FILE` schaltet es HTTPS ein |
| `TLS_KEY_FILE`            | –                               | Privater Schlüssel (PEM) zum Zertifikat                              |
| `DATA_DIR`                | – (im Image: `/data`)           | Hier werden die Tische gesichert; leer = nur im Arbeitsspeicher      |
| `STATIC_DIR`              | gebautes Frontend               | Verzeichnis mit `index.html` und `assets/`                           |

Zahlenkarten fließen in den Durchschnitt ein, alle anderen Karten (`?`, `coffee` oder z. B.
T-Shirt-Größen) nicht.

### HTTPS

Mit Zertifikat und Schlüssel spricht der Server selbst HTTPS – auf demselben Port und samt
Echtzeitverbindung (`wss://`). Ohne die beiden Angaben bleibt es bei HTTP.

Für Docker Compose die PEM-Dateien nach `./certs` legen (der Ordner ist von Git und vom Image-Build
ausgeschlossen) und neben `docker-compose.yml` eine Datei `.env` anlegen:

```dotenv
TLS_CERT_FILE=/certs/cert.pem
TLS_KEY_FILE=/certs/key.pem
```

Nach `docker compose up --build` ist AllInScrum unter <https://localhost:41400> erreichbar. Die
`.env`-Datei ist der zuverlässigste Weg: Git Bash unter Windows verbiegt Pfade wie `/certs/…` auf
der Kommandozeile.

Für lokale Tests ohne Browserwarnung eignet sich [mkcert](https://github.com/FiloSottile/mkcert):

```bash
mkcert -install
mkcert -cert-file certs/cert.pem -key-file certs/key.pem localhost 127.0.0.1 ::1
```

Ohne Docker genügt `TLS_CERT_FILE=… TLS_KEY_FILE=… npm start`. Der Server liest die Dateien beim
Start – nach einer Zertifikatserneuerung also neu starten. Unter Linux muss der Schlüssel für den
Container-Benutzer `node` (UID 1000) lesbar sein.

### Hinter einem Reverse Proxy

Der Proxy muss WebSockets durchreichen (`Upgrade`/`Connection`-Header für `/socket.io/`). Setze
`TRUST_PROXY=true`, damit die Sperre gegen das Durchprobieren von Codes die echte
Client-Adresse sieht – aber nur, wenn wirklich ein vertrauenswürdiger Proxy davor sitzt.

## Kubernetes

Unter [`deploy/k8s`](deploy/k8s) liegen Kustomize-Manifeste (Namespace, ConfigMap,
PersistentVolumeClaim, Deployment, Service, Ingress für ingress-nginx, NetworkPolicy). Vorher in `ingress.yaml` Hostname,
IngressClass und TLS-Secret anpassen, dann:

```bash
kubectl apply -k deploy/k8s
```

Das Image baut die GitHub Action [`image.yml`](.github/workflows/image.yml) und legt es als
`ghcr.io/lcsl90/allinscrum` ab (`main` → `latest`, Tag `v1.2.3` → `1.2.3`). Ein anderes Image
oder eine feste Version setzt man in `kustomization.yaml` unter `images`. Ist das Paket privat,
braucht der Namespace ein `imagePullSecret`.

Helm und Kustomize verwenden standardmäßig `latest`. Das Label `app.kubernetes.io/version`
am Pod nennt die für das Release vorgesehene App-Version. Bei Kustomize steht sie in
`kustomization.yaml` unter `labels`. Helm nutzt dafür die `appVersion` des Charts oder, wenn
du einen anderen Image-Tag setzt, diesen Tag.

### Helm

Dasselbe als Chart unter [`deploy/helm/allinscrum`](deploy/helm/allinscrum):

```bash
helm upgrade --install allinscrum deploy/helm/allinscrum \
  --namespace allinscrum --create-namespace \
  --set image.tag=1.2.3 \
  --set ingress.enabled=true --set ingress.host=allinscrum.example.com
```

Die wichtigsten Werte (alle in [`values.yaml`](deploy/helm/allinscrum/values.yaml) beschrieben):

| Wert                                       | Standard                                  | Bedeutung                                                              |
| ------------------------------------------ | ----------------------------------------- | ---------------------------------------------------------------------- |
| `image.repository` / `image.tag`           | `ghcr.io/lcsl90/allinscrum` / `latest`    | Image; für den Betrieb eine feste Version setzen                       |
| `namespace`                                | `allinscrum`                              | Namespace aller Ressourcen; leer = Namespace des Releases              |
| `config.*`                                 | wie oben                                  | Umgebungsvariablen aus dem Abschnitt Konfiguration                     |
| `ingress.enabled` / `ingress.host`         | `false` / Beispielname                    | Ingress (ingress-nginx); setzt zugleich `TRUST_PROXY=true`             |
| `ingress.tls.secretName`                   | `<Release>-tls`                           | TLS-Secret, z. B. von cert-manager                                     |
| `persistence.enabled` / `persistence.size` | `true` / `256Mi`                          | Daten-Volume für die Tische; `existingClaim` nutzt ein eigenes         |
| `persistence.storageClass`                 | Cluster-Standard                          | StorageClass des Volumes; `-` = keine (vorhandenes PV)                 |
| `networkPolicy.enabled`                    | `true`                                    | Nur der HTTP-Port ist erreichbar, kein ausgehender Verkehr             |
| `podSecurityContext` / `securityContext`   | nicht root (UID 1000), Root-FS nur lesbar | Sicherheitskontext von Pod und Container; Felder per `null` entfernbar |

Ohne Ingress erreicht man den Dienst zum Ausprobieren über
`kubectl -n allinscrum port-forward svc/allinscrum 41400:80`. `helm uninstall` löscht auch das
Daten-Volume und damit die Tische.

### Betriebshinweise

- **Genau ein Replikat.** Laufende Runden leben im Arbeitsspeicher eines Prozesses – mehrere Pods
  würden Tische aufteilen. Deshalb auch `strategy: Recreate`. Die Tische selbst überstehen ein
  Deploy im PersistentVolumeClaim `allinscrum-data` (256 Mi, ReadWriteOnce); eine laufende Runde
  beginnt danach neu.
- TLS endet am Ingress, der Pod spricht HTTP. `TRUST_PROXY` ist in der ConfigMap bereits `true`.
- Der Pod läuft als UID 1000 ohne Capabilities und ohne ServiceAccount-Token; schreiben darf er
  nur ins Daten-Volume.

## Datenschutz

Es gibt keine Konten und keine Datenbank. Name und Foto liegen im Cookie des eigenen Browsers
und werden nur an den Tisch übertragen, an dem man sitzt. Wer am Tisch sitzt, lebt nur im
Arbeitsspeicher. Gesichert werden ausschließlich die Tische selbst: Join-Code, Tischname, Deck,
Referenzstory und die Ergebnisse der letzten 24 Stunden – keine Namen, keine Fotos, keine
einzelnen Karten. Nach vier Wochen ohne Besuch wird ein Tisch gelöscht.

## Entwicklung

Voraussetzung: Node.js ≥ 22.18.

```bash
npm install
npm run dev          # Oberfläche auf http://localhost:5173 mit Hot Reload
npm test             # Unit- und Integrationstests
npm run test:e2e     # Playwright (einmalig vorher: npx playwright install chromium)
npm run check        # Typecheck, Lint und Tests – vor jedem Commit
```

Gearbeitet wird strikt testgetrieben. Architektur, Testpyramide und Konventionen stehen in
[`AGENTS.md`](AGENTS.md).

## Lizenz

[Apache License 2.0](LICENSE)
