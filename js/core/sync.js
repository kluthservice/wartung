// Automatischer Abgleich mit dem firmeneigenen Server (PocketBase).
//
// Jeder Eintrag (Anlage, Protokoll, Vorlage, gemeinsame Einstellung) liegt auf dem Server als ein
// Datensatz in der Sammlung „datensaetze“. Abgleich in zwei Schritten:
//   1. Holen: alle Datensätze, die seit dem letzten Abgleich auf dem Server geändert wurden.
//   2. Senden: alle lokal vorgemerkten Einträge (siehe DB.vormerken).
// Bei Konflikten gewinnt der neuere Stand (geaendert_am). Löschungen werden als Vermerk übertragen.
import { DB } from './db.js';
import { erzeugeId } from './util.js';
import { STANDARD_SERVER } from './cloud-config.js';

const SAMMLUNG = 'datensaetze';
const ARTEN = ['anlagen', 'protokolle', 'vorlagen'];
// Gemeinsame Einstellungen (wie in der Sicherung); Techniker und Unterschrift bleiben gerätebezogen
export const SYNC_EINSTELLUNGEN = ['firma', 'unterschriftFelder', 'syncErinnerung'];
const SEITE = 200;
const INTERVALL_MS = 60_000;
const TOKEN_ERNEUERN_MS = 12 * 3600_000;
// Für Einstellungen, die beim ersten Verbinden schon auf dem Gerät waren: Server-Stand hat Vorrang
const URALT = '1970-01-01T00:00:00.000Z';

export const standardServer = () => STANDARD_SERVER;

const zeitVon = (o) => o?.geaendert_am || o?.erstellt_am || '';

class AnmeldungAbgelaufen extends Error {}

// ── Konfiguration (gerätebezogen, nicht in Sicherungen) ─────

const konfig = () => DB.einstellung('cloud', null);
const speichereKonfig = (k) => DB.setzeEinstellung('cloud', k);

export async function cloudStatus() {
  const [k, ausstehend] = await Promise.all([konfig(), DB.einstellung('cloudAusstehend', {})]);
  return {
    verbunden: !!k?.token,
    server: k?.server || '',
    email: k?.email || '',
    benutzer: k?.benutzer || '',
    letzterAbgleich: k?.letzterAbgleich || null,
    fehler: k?.fehler || null,
    ausstehend: k?.token ? Object.keys(ausstehend).length : 0,
    laeuft: !!laeuft,
  };
}

/** Cloud-Abgleich eingerichtet – auch bei abgelaufener Anmeldung, nur nicht nach bewusstem Abmelden. */
export async function cloudAktiv() {
  const k = await konfig();
  return !!(k?.token || (k?.server && !k.abgemeldet));
}

function serverNormalisieren(server) {
  let s = String(server || '').trim().replace(/\/+$/, '');
  if (s && !/^https?:\/\//i.test(s)) s = `https://${s}`;
  return s;
}

const meldeStatus = () => document.dispatchEvent(new CustomEvent('sync-status'));

// ── Server-Zugriff ───────────────────────────────────────────

async function anfrage(k, pfad, { method = 'GET', body } = {}) {
  let antwort;
  try {
    antwort = await fetch(`${k.server}/api/${pfad}`, {
      method,
      headers: { Authorization: k.token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new Error('Server nicht erreichbar');
  }
  if (antwort.status === 401) throw new AnmeldungAbgelaufen('Anmeldung abgelaufen – bitte neu anmelden');
  if (antwort.status === 404 && method === 'GET') return null;
  if (!antwort.ok) {
    let text = '';
    try { text = (await antwort.json()).message || ''; } catch { /* leer */ }
    throw new Error(`Server meldet Fehler ${antwort.status}${text ? `: ${text}` : ''}`);
  }
  return antwort.status === 204 ? null : antwort.json();
}

// Feste Datensatz-ID je Eintrag (PocketBase: 15 Zeichen a–z, 0–9)
const ID_ZEICHEN = 'abcdefghijklmnopqrstuvwxyz0123456789';
async function satzId(schluessel) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(schluessel)));
  return Array.from(hash.slice(0, 15), b => ID_ZEICHEN[b % 36]).join('');
}

const teile = (schluessel) => {
  const i = schluessel.indexOf(':');
  return [schluessel.slice(0, i), schluessel.slice(i + 1)];
};

// ── Anmelden / Abmelden ──────────────────────────────────────

export async function anmelden(server, email, passwort) {
  const s = serverNormalisieren(server);
  if (!s) throw new Error('Bitte die Server-Adresse eingeben');
  let antwort;
  try {
    antwort = await fetch(`${s}/api/collections/users/auth-with-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identity: email.trim(), password: passwort }),
    });
  } catch {
    throw new Error('Server nicht erreichbar – Adresse und Internetverbindung prüfen');
  }
  if (antwort.status === 400) throw new Error('E-Mail oder Passwort ist falsch');
  if (!antwort.ok) throw new Error(`Anmeldung fehlgeschlagen (Fehler ${antwort.status})`);
  const { token, record } = await antwort.json();

  const vorher = await konfig();
  const gleicherServer = vorher?.server === s;
  await speichereKonfig({
    server: s,
    email: email.trim(),
    token,
    tokenZeit: new Date().toISOString(),
    benutzer: record?.name || record?.email || email.trim(),
    geraet: vorher?.geraet || erzeugeId('g_'),
    letzterPull: gleicherServer ? vorher.letzterPull || '' : '',
    letzterAbgleich: gleicherServer ? vorher.letzterAbgleich || null : null,
    fehler: null,
  });
  // Alles vormerken – Unverändertes wird beim Senden übersprungen; so kommt auch ein neu
  // aufgesetzter Server wieder zu allen Daten
  await allesVormerken();
  meldeStatus();
  return abgleichen();
}

export async function abmelden() {
  const k = await konfig();
  if (k) await speichereKonfig({ ...k, token: null, fehler: null, abgemeldet: true });
  meldeStatus();
}

// Beim ersten Verbinden: alles auf dem Gerät hochladen (Konflikte entscheidet der Zeitstempel)
async function allesVormerken() {
  const schluessel = [];
  for (const art of ARTEN) for (const o of await DB[art].alle()) schluessel.push(`${art}:${o.id}`);
  const einstellungen = [];
  for (const key of SYNC_EINSTELLUNGEN) if (await DB.einstellung(key) != null) einstellungen.push(`einstellungen:${key}`);
  await DB.ausstehendAendern(liste => {
    const jetzt = new Date().toISOString();
    for (const k of schluessel) liste[k] ??= jetzt;
    for (const k of einstellungen) liste[k] ??= URALT;
  });
}

// ── Abgleich ─────────────────────────────────────────────────

let laeuft = null;
let nochmal = false;

/** Startet einen Abgleich (läuft bereits einer, folgt direkt danach ein weiterer). */
export function abgleichen() {
  if (laeuft) { nochmal = true; return laeuft; }
  laeuft = (async () => {
    let ergebnis = { geholt: 0, gesendet: 0 };
    try {
      do {
        nochmal = false;
        const r = await einmalAbgleichen();
        if (!r) break;
        ergebnis = { geholt: ergebnis.geholt + r.geholt, gesendet: ergebnis.gesendet + r.gesendet };
      } while (nochmal);
      return ergebnis;
    } finally {
      laeuft = null;
      meldeStatus();
    }
  })();
  meldeStatus();
  return laeuft;
}

async function einmalAbgleichen() {
  let k = await konfig();
  if (!k?.token) return null;
  if (!navigator.onLine) return null;
  try {
    k = await tokenErneuern(k);
    const geholt = await holen(k);
    const gesendet = await senden(k);
    k = await konfig();
    await speichereKonfig({ ...k, letzterAbgleich: new Date().toISOString(), fehler: null });
    if (geholt) document.dispatchEvent(new CustomEvent('sync-daten', { detail: { anzahl: geholt } }));
    // Vorgemerkte Protokoll-Mails nachholen (läuft im Hintergrund weiter)
    import('./versand.js').then(m => m.versandAbarbeiten()).catch(err => console.warn('Mailversand:', err));
    return { geholt, gesendet };
  } catch (e) {
    const aktuell = await konfig();
    if (e instanceof AnmeldungAbgelaufen) {
      await speichereKonfig({ ...aktuell, token: null, fehler: e.message });
      document.dispatchEvent(new CustomEvent('sync-abgemeldet'));
    } else {
      await speichereKonfig({ ...aktuell, fehler: e.message });
    }
    console.warn('Cloud-Abgleich:', e);
    return null;
  }
}

async function tokenErneuern(k) {
  if (k.tokenZeit && Date.now() - new Date(k.tokenZeit) < TOKEN_ERNEUERN_MS) return k;
  const r = await anfrage(k, 'collections/users/auth-refresh', { method: 'POST' });
  const neu = { ...(await konfig()), token: r.token, tokenZeit: new Date().toISOString() };
  await speichereKonfig(neu);
  return neu;
}

async function holen(k) {
  let seit = k.letzterPull || '';
  let geaendert = 0;
  for (let seite = 1; ; seite++) {
    const filter = seit ? `&filter=${encodeURIComponent(`updated>="${seit}"`)}` : '';
    const r = await anfrage(k, `collections/${SAMMLUNG}/records?page=${seite}&perPage=${SEITE}&sort=updated,id&skipTotal=1${filter}`);
    const saetze = r?.items || [];
    for (const satz of saetze) if (await anwenden(satz)) geaendert++;
    if (saetze.length) {
      const neuester = saetze[saetze.length - 1].updated;
      const aktuell = await konfig();
      if (!aktuell.letzterPull || neuester > aktuell.letzterPull) {
        await speichereKonfig({ ...aktuell, letzterPull: neuester });
      }
    }
    if (saetze.length < SEITE) break;
  }
  return geaendert;
}

/** Übernimmt einen Server-Datensatz, wenn er neuer ist als der Stand auf dem Gerät. Liefert true bei Änderung. */
async function anwenden(satz) {
  const { art, oid, daten, zeit = '', geloescht } = satz;
  const schluessel = `${art}:${oid}`;
  const ausstehend = await DB.einstellung('cloudAusstehend', {});
  const vorgemerkt = ausstehend[schluessel];

  if (art === 'einstellungen') {
    if (!SYNC_EINSTELLUNGEN.includes(oid)) return false;
    const zeiten = await DB.einstellung('cloudEinstellungZeiten', {});
    if (vorgemerkt && vorgemerkt > zeit) return false;
    if ((zeiten[oid] || '') >= zeit && !vorgemerkt) return false;
    await DB.setzeEinstellung(oid, geloescht ? null : daten);
    zeiten[oid] = zeit;
    await DB.setzeEinstellung('cloudEinstellungZeiten', zeiten);
    await vormerkungEntfernen(schluessel, vorgemerkt);
    return true;
  }

  if (!ARTEN.includes(art)) return false;
  const lokal = await DB[art].hole(oid);
  const geloeschtListe = await DB.einstellung('geloescht', {});
  const lokalZeit = lokal ? zeitVon(lokal) : (geloeschtListe[schluessel] || '');

  if (lokalZeit > zeit || (vorgemerkt && lokalZeit === zeit)) {
    // Gerät ist neuer: sicherstellen, dass es hochgeladen wird
    if (!vorgemerkt) await DB.ausstehendAendern(liste => { liste[schluessel] ??= new Date().toISOString(); });
    return false;
  }
  if (geloescht) {
    if (!lokal) return false;
    await DB[art].entferne(oid);
    geloeschtListe[schluessel] = zeit;
    await DB.setzeEinstellung('geloescht', geloeschtListe);
    await vormerkungEntfernen(schluessel, vorgemerkt);
    return true;
  }
  if (lokal && lokalZeit === zeit) return false;
  if (!daten || daten.id !== oid) return false;
  await DB[art].speichereViele([daten]);
  await vormerkungEntfernen(schluessel, vorgemerkt);
  return true;
}

// Nur entfernen, wenn seitdem keine neue lokale Änderung vorgemerkt wurde
const vormerkungEntfernen = (schluessel, zeit) => zeit
  ? DB.ausstehendAendern(liste => { if (liste[schluessel] === zeit) delete liste[schluessel]; })
  : Promise.resolve();

async function senden(k) {
  const ausstehend = await DB.einstellung('cloudAusstehend', {});
  let anzahl = 0;
  for (const [schluessel, vorgemerkt] of Object.entries(ausstehend)) {
    if (await hochladen(k, schluessel, vorgemerkt)) anzahl++;
    await vormerkungEntfernen(schluessel, vorgemerkt);
  }
  return anzahl;
}

async function hochladen(k, schluessel, vorgemerkt) {
  const [art, oid] = teile(schluessel);
  let satz;
  if (art === 'einstellungen') {
    if (!SYNC_EINSTELLUNGEN.includes(oid)) return false;
    const wert = await DB.einstellung(oid);
    satz = { daten: wert ?? null, zeit: vorgemerkt, geloescht: wert == null };
  } else if (ARTEN.includes(art)) {
    const obj = await DB[art].hole(oid);
    satz = obj
      ? { daten: obj, zeit: zeitVon(obj) || vorgemerkt, geloescht: false }
      : { daten: null, zeit: (await DB.einstellung('geloescht', {}))[schluessel] || vorgemerkt, geloescht: true };
  } else {
    return false;
  }

  const id = await satzId(schluessel);
  // Über die Liste abfragen: ein fehlender Datensatz liefert eine leere Liste statt eines 404-Fehlers
  const treffer = await anfrage(k, `collections/${SAMMLUNG}/records?perPage=1&skipTotal=1&filter=${encodeURIComponent(`id="${id}"`)}`);
  const vorhanden = treffer?.items?.[0] || null;
  if (vorhanden) {
    // Auf dem Server liegt ein neuerer Stand → den übernehmen statt überschreiben
    if ((vorhanden.zeit || '') > satz.zeit) { await anwenden(vorhanden); return false; }
    if (vorhanden.zeit === satz.zeit && !!vorhanden.geloescht === satz.geloescht && art !== 'einstellungen') return false;
    if (vorhanden.geloescht && satz.geloescht) return false;
  }
  // Auch eine Löschung ohne Server-Datensatz wird vermerkt, damit andere Geräte sie übernehmen

  const body = { art, oid, ...satz, geraet: k.geraet };
  if (vorhanden) await anfrage(k, `collections/${SAMMLUNG}/records/${id}`, { method: 'PATCH', body });
  else await anfrage(k, `collections/${SAMMLUNG}/records`, { method: 'POST', body: { id, ...body } });

  if (art === 'einstellungen') {
    const zeiten = await DB.einstellung('cloudEinstellungZeiten', {});
    zeiten[oid] = satz.zeit;
    await DB.setzeEinstellung('cloudEinstellungZeiten', zeiten);
  }
  return true;
}

// ── Automatik ────────────────────────────────────────────────

let eingerichtet = false;

/** Beim App-Start: Abgleich jetzt, nach Änderungen, beim Zurückkehren in die App und jede Minute. */
export function syncEinrichten() {
  if (eingerichtet) return;
  eingerichtet = true;
  let timer;
  window.addEventListener('daten-geaendert', () => {
    clearTimeout(timer);
    timer = setTimeout(() => abgleichen(), 2000);
  });
  window.addEventListener('online', () => abgleichen());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') abgleichen();
  });
  setInterval(() => { if (document.visibilityState === 'visible') abgleichen(); }, INTERVALL_MS);
  abgleichen();
}
