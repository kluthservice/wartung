# Cloud-Abgleich einrichten – Schritt für Schritt

Diese Anleitung ist für Leute ohne Server-Erfahrung geschrieben. Du musst nichts verstehen,
nur genau abtippen bzw. kopieren. Plane etwa **45 Minuten** ein.

**Was du brauchst:**
- den Hetzner-Server (hast du schon)
- die E-Mail von Hetzner mit der **IP-Adresse** und dem **root-Passwort** des Servers
- Zugang zur Verwaltung eurer **Domain** (z. B. bei IONOS, Strato, All-Inkl …) – falls ihr keine habt, siehe Schritt 2, Variante B
- diesen PC

> **Wenn irgendwo etwas anders aussieht oder eine Fehlermeldung kommt:** nicht weitermachen.
> Die letzten Zeilen markieren, kopieren und Claude schicken.

---

## Schritt 1 – IP-Adresse heraussuchen

1. Öffne https://console.hetzner.com und melde dich an.
2. Klick auf dein Projekt und dann auf deinen Server.
3. Oben steht die **IPv4-Adresse**, vier Zahlen mit Punkten, z. B. `49.12.34.56`.
4. Schreib sie dir auf. Überall, wo in dieser Anleitung `IP-ADRESSE` steht, setzt du diese Zahlen ein.

---

## Schritt 2 – Eine Internet-Adresse für den Server

Die App braucht eine richtige Adresse wie `sync.eure-firma.de`, damit die Verbindung verschlüsselt ist.

### Variante A – ihr habt eine eigene Domain (empfohlen)

1. Melde dich bei dem Anbieter an, bei dem eure Domain liegt (dort, wo ihr die Domain bezahlt).
2. Such den Bereich **DNS**, **DNS-Einstellungen** oder **Subdomains**.
3. Leg einen neuen Eintrag an:
   - **Typ:** `A`
   - **Name / Host / Subdomain:** `sync`
   - **Wert / Ziel / IP-Adresse:** deine `IP-ADRESSE`
4. Speichern.

Deine Server-Adresse ist jetzt **`sync.eure-domain.de`** (mit eurer echten Domain). Schreib sie auf.
Es kann bis zu einer Stunde dauern, bis sie funktioniert – mach in der Zeit einfach weiter.

### Variante B – keine eigene Domain

Nimm deine IP-Adresse, ersetze die **Punkte durch Bindestriche** und häng `.sslip.io` an.

Beispiel: aus `49.12.34.56` wird **`49-12-34-56.sslip.io`**

Das ist deine Server-Adresse. Schreib sie auf. Hier musst du nichts einrichten.

---

## Schritt 3 – PowerShell öffnen

1. Klick unten auf das **Windows-Startmenü**.
2. Tippe `PowerShell`.
3. Klick auf **Windows PowerShell**.

Es öffnet sich ein blaues oder schwarzes Fenster mit Text. Hier tippst du die Befehle ein.

**Zwei Tipps für dieses Fenster:**
- **Einfügen** geht mit einem **Rechtsklick** ins Fenster.
- Beim **Passwort-Eintippen erscheint nichts** – keine Sternchen, kein Cursor. Das ist normal.
  Einfach tippen (oder per Rechtsklick einfügen) und **Enter** drücken.

---

## Schritt 4 – Die Einrichtungsdateien auf den Server kopieren

1. Kopiere diesen Befehl, füge ihn ins PowerShell-Fenster ein und ersetze **`IP-ADRESSE`** durch deine Zahlen:

   ```
   scp -r "C:\Users\marti\Documents\Eigene Anwendungen\wartung\server" root@IP-ADRESSE:/root/
   ```

2. Drück **Enter**.
3. Beim allerersten Mal kommt eine Frage, die mit `Are you sure you want to continue connecting` endet.
   Tippe **`yes`** und drück **Enter**.
4. Dann kommt `root@...'s password:` – gib das **root-Passwort aus der Hetzner-E-Mail** ein und drück **Enter**.
5. Es erscheinen ein paar Zeilen mit Dateinamen und `100%`. Fertig.

---

## Schritt 5 – Auf dem Server anmelden

1. Tippe im selben Fenster (wieder `IP-ADRESSE` ersetzen):

   ```
   ssh root@IP-ADRESSE
   ```

2. Drück **Enter** und gib wieder das root-Passwort ein.
3. **Falls du aufgefordert wirst, das Passwort zu ändern** (`You are required to change your password`):
   - zuerst noch einmal das **alte** Passwort eingeben,
   - dann zweimal ein **neues** Passwort. Gut aufschreiben und sicher aufbewahren!
   - Danach meldest du dich mit `ssh root@IP-ADRESSE` und dem neuen Passwort neu an.
4. Du bist richtig, wenn die letzte Zeile so ähnlich aussieht: `root@wartung-sync:~#`

Ab jetzt läuft alles, was du tippst, **auf dem Server**.

---

## Schritt 6 – Das Einrichtungsprogramm starten

1. Tippe (ersetze **`DEINE-SERVER-ADRESSE`** durch die Adresse aus Schritt 2):

   ```
   bash /root/server/einrichten.sh DEINE-SERVER-ADRESSE
   ```

   Beispiel: `bash /root/server/einrichten.sh sync.eure-firma.de`

2. Drück **Enter**. Jetzt läuft sehr viel Text durch – das ist normal und dauert **2 bis 5 Minuten**.
   Nichts anklicken, einfach warten.
3. Am Ende fragt das Programm:
   - `E-Mail des Administrators:` → deine E-Mail-Adresse eintippen, **Enter**
   - `Passwort (mind. 10 Zeichen):` → ein **neues** Passwort ausdenken, eintippen (man sieht nichts), **Enter**.
     Das ist das Passwort für die Verwaltungsseite. **Aufschreiben!**
4. Ganz unten steht dann: **`Fertig. Dashboard: https://…/_/`**

Du kannst das Fenster jetzt schließen.

---

## Schritt 7 – Konten für die Techniker anlegen

1. Öffne im Browser: **`https://DEINE-SERVER-ADRESSE/_/`**
   (der Schrägstrich, Unterstrich, Schrägstrich am Ende gehört dazu)
   - Falls eine Warnung oder „Seite nicht erreichbar“ kommt: bei Variante A ist die Adresse vermutlich noch nicht bereit.
     Eine halbe Stunde warten und erneut versuchen.
2. Melde dich mit der **E-Mail und dem Passwort aus Schritt 6** an.
3. Links siehst du **users**. Klick darauf.
4. Klick oben rechts auf **+ New record**.
5. Ausfüllen:
   - **email:** E-Mail-Adresse des Technikers
   - **password** und **passwordConfirm:** ein Passwort für diesen Techniker (zweimal gleich)
   - **name:** Vor- und Nachname
6. Unten auf **Create** klicken.
7. Für jeden Techniker wiederholen – **auch für dich selbst**, falls du die App nutzt.

Die Zugangsdaten gibst du den Technikern persönlich (nicht per WhatsApp-Gruppe o. Ä.).

### Tägliche Sicherung einschalten

1. Links unten auf **Settings** (Zahnrad), dann **Backups**.
2. **Enable auto backups** einschalten.
3. Bei der Zeitangabe `0 3 * * *` eintragen (= jede Nacht um 3 Uhr), bei **Max kept** `14`.
4. **Save changes**.

---

## Schritt 8 – Die neue App-Version auf GitHub hochladen

1. Öffne https://github.com/kluthservice/wartung und melde dich an.
2. Klick oben auf **Add file** → **Upload files**.
3. Öffne im Windows-Explorer den Ordner `C:\Users\marti\Documents\Eigene Anwendungen\wartung`.
4. Markiere dort **den Ordner `js`, den Ordner `server`, die Datei `sw.js` und die Datei `README.md`**
   (Strg gedrückt halten und nacheinander anklicken).
5. Zieh alles zusammen mit der Maus in das GitHub-Fenster auf die Fläche „Drag files here“.
6. Warte, bis alle Dateien aufgelistet sind. Unten bei **Commit changes** einfach auf den grünen Knopf
   **Commit changes** klicken.
7. Etwa 2 Minuten warten.

---

## Schritt 9 – In der App anmelden

**Auf jedem Gerät** (Handy, Tablet, PC):

1. Die Wartungs-App öffnen.
2. Unten bzw. links auf **Daten**.
3. Ganz unten bei **App & Speicher** auf **Nach Updates suchen** bzw. **Jetzt aktualisieren** tippen.
   Die App startet neu.
4. Wieder auf **Daten**. Ganz oben steht jetzt **Cloud-Abgleich**.
5. Eintragen:
   - **Server-Adresse:** `https://DEINE-SERVER-ADRESSE`
   - **E-Mail** und **Passwort** des Technikers (aus Schritt 7)
6. **Anmelden & abgleichen** tippen.
7. Es erscheint „Verbunden …“ und oben steht **aktiv**. Fertig.

**Wichtig:** Fang mit dem Gerät an, auf dem die **meisten bzw. aktuellsten Daten** sind.
Erst danach die anderen Geräte anmelden.

Ab jetzt gleicht die App alles von selbst ab. Das tägliche Importieren und Sichern von Hand entfällt.

---

## Kurz geprüft – funktioniert alles?

1. Auf Gerät 1 bei einer Anlage etwas ändern, z. B. den Standort.
2. Auf Gerät 2 die App öffnen bzw. eine Minute warten.
3. Die Änderung ist da. ✔

---

## Wenn später etwas ist

| Problem | Was tun |
|---|---|
| In der App steht „Anmeldung abgelaufen“ | Unter **Daten → Cloud-Abgleich** einfach neu anmelden. |
| In der App steht „Server nicht erreichbar“ | Internet prüfen. Die App arbeitet weiter und sendet später. |
| Ein Techniker hört auf | Verwaltungsseite (`https://DEINE-SERVER-ADRESSE/_/`) → **users** → Konto anklicken → löschen. |
| Neuer Techniker | Wie Schritt 7. |
| Passwort eines Technikers vergessen | Verwaltungsseite → **users** → Konto anklicken → neues Passwort eintragen → **Save changes**. |

**Bitte die Uhrzeit auf allen Geräten automatisch stellen lassen.** Wenn zwei Leute denselben Eintrag
ändern, gewinnt die spätere Änderung – das klappt nur mit richtiger Uhrzeit.

---

## Für Technikinteressierte

- Auf dem Server läuft **PocketBase** als Dienst `pocketbase` (`systemctl status pocketbase`), Daten in `/opt/pocketbase/pb_data`.
- HTTPS-Zertifikat kommt automatisch von Let's Encrypt.
- Firewall erlaubt nur SSH (22), HTTP (80) und HTTPS (443).
- Sicherheits-Updates des Systems laufen automatisch.
- **PocketBase aktualisieren:** In `einrichten.sh` die Zeile `PB_VERSION` ändern, Ordner erneut kopieren (Schritt 4) und das Skript erneut ausführen (Schritt 6).
- **App unter anderer Adresse als `https://kluthservice.github.io`:** Zeile `ORIGINS` in `einrichten.sh` anpassen und das Skript erneut ausführen.
- DSGVO: In der Hetzner-Konsole unter *Konto › Auftragsverarbeitung* den AV-Vertrag abschließen.
