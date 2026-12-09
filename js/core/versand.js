// Protokoll nach dem Abschluss als PDF per E-Mail an den Kunden.
//
// Ablauf: Beim Abschluss wird der Versand vorgemerkt (p.versand.status = 'ausstehend').
// Das Gerät erzeugt das PDF und lädt es zum eigenen Server hoch, der die Mail verschickt.
// Ohne Internet bleibt der Versand vorgemerkt und wird beim nächsten Abgleich nachgeholt –
// nur von dem Gerät, auf dem abgeschlossen wurde (der Server verhindert zusätzlich Doppelversand).
import { DB } from './db.js';
import { jetztIso, formatDatum } from './util.js';
import { ERGEBNISSE, UNTERSCHRIFT_STANDARD } from './model.js';

const EMAIL_MUSTER = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[a-z]{2,}$/i;
export const emailGueltig = (s) => EMAIL_MUSTER.test(String(s || '').trim());

// Wartezeit zwischen automatischen Versuchen: 1, 2, 4 … höchstens 60 Minuten
const wartezeitMs = (versuche) => Math.min(60, 2 ** Math.max(0, versuche - 1)) * 60e3;

const melde = (id) => document.dispatchEvent(new CustomEvent('versand-status', { detail: { id } }));

/** Beim Abschluss: Versand vormerken (ändert p, speichert nicht). */
export async function vormerken(p) {
  const email = String(p.versand?.email || '').trim();
  if (!email) {
    if (p.versand) p.versand.status = null;
    return false;
  }
  const k = await DB.einstellung('cloud', null);
  p.versand = {
    ...p.versand,
    email,
    status: 'ausstehend',
    stand: p.abgeschlossen_am,
    angefordert_am: jetztIso(),
    geraet: k?.geraet || null,
    versuche: 0,
    naechster_versuch: null,
    fehler: null,
  };
  return true;
}

// Nur den Versand-Teil eines Protokolls ändern (das Protokoll selbst kann inzwischen anders sein)
async function versandAktualisieren(id, aenderung) {
  const p = await DB.protokolle.hole(id);
  if (!p) return null;
  p.versand = { ...(p.versand || {}), ...aenderung };
  p.geaendert_am = jetztIso(); // damit andere Geräte den Versandstand übernehmen
  await DB.protokolle.speichere(p);
  melde(id);
  return p;
}

const laufend = new Set();

/**
 * Verschickt den Bericht eines abgeschlossenen Protokolls.
 * Ergebnis: { status: 'gesendet' | 'wartet' | 'fehler', meldung }
 */
export async function senden(id) {
  if (laufend.has(id)) return { status: 'wartet', meldung: 'Versand läuft bereits' };
  laufend.add(id);
  try {
    return await sendenIntern(id);
  } finally {
    laufend.delete(id);
  }
}

async function sendenIntern(id) {
  const p = await DB.protokolle.hole(id);
  if (!p || p.status !== 'abgeschlossen' || !p.versand?.email) return { status: 'fehler', meldung: 'Nichts zu versenden' };
  if (p.versand.status === 'gesendet') return { status: 'gesendet', meldung: 'Bereits gesendet' };

  const k = await DB.einstellung('cloud', null);
  if (!k?.server || !k?.token) {
    await versandAktualisieren(id, { status: 'ausstehend', fehler: 'Gerät ist nicht mit dem Server verbunden (Daten › Cloud-Abgleich)' });
    return { status: 'wartet', meldung: 'Der Bericht wird gesendet, sobald das Gerät mit dem Server verbunden ist (Daten › Cloud-Abgleich).' };
  }
  if (!navigator.onLine) {
    await versandAktualisieren(id, { status: 'ausstehend', fehler: 'Keine Internetverbindung' });
    return { status: 'wartet', meldung: 'Keine Internetverbindung – der Bericht wird automatisch gesendet, sobald wieder Netz da ist.' };
  }

  const [firma, usStandard, pdfModul, austausch] = await Promise.all([
    DB.einstellung('firma', {}),
    DB.einstellung('unterschriftFelder', UNTERSCHRIFT_STANDARD),
    import('../io/pdf.js'),
    import('../io/austausch.js'),
  ]);
  const blob = await pdfModul.berichtPdf(p, firma || {}, usStandard);
  const s = p.anlage?.stammdaten || {};
  const daten = new FormData();
  const felder = {
    protokoll: p.id,
    stand: p.versand.stand || p.abgeschlossen_am || '',
    email: p.versand.email,
    anlage: s.bezeichnung || s.kommission || '',
    kommission: s.kommission || '',
    standort: p.meta?.standort || s.standort || '',
    datum: formatDatum(p.datum),
    ergebnis: ERGEBNISSE[p.ergebnis]?.label || '',
    techniker: p.meta?.techniker || '',
    firma: firma?.name || '',
    dateiname: austausch.protokollDateiname(p, 'pdf'),
  };
  for (const [name, wert] of Object.entries(felder)) daten.append(name, wert);
  daten.append('pdf', blob, felder.dateiname);

  let antwort;
  try {
    antwort = await fetch(`${k.server}/api/wartung/bericht-senden`, {
      method: 'POST', headers: { Authorization: k.token }, body: daten,
    });
  } catch {
    return fehlschlag(p, 'Server nicht erreichbar');
  }
  let d = {};
  try { d = await antwort.json(); } catch { /* leer */ }

  if (antwort.ok) {
    await versandAktualisieren(id, { status: 'gesendet', gesendet_am: d.gesendet_am || jetztIso(), fehler: null, naechster_versuch: null });
    return { status: 'gesendet', meldung: `Bericht an ${p.versand.email} gesendet` };
  }
  if (antwort.status === 400 && d.status === 'adresse_ungueltig') {
    await versandAktualisieren(id, { status: 'fehler', fehler: d.meldung || 'E-Mail-Adresse ungültig' });
    return { status: 'fehler', meldung: d.meldung || 'E-Mail-Adresse ungültig' };
  }
  if (antwort.status === 401 || antwort.status === 403) {
    return fehlschlag(p, 'Anmeldung am Server abgelaufen – bitte unter Daten › Cloud-Abgleich neu anmelden');
  }
  return fehlschlag(p, d.meldung || `Server meldet Fehler ${antwort.status}`);
}

// Vorübergehender Fehler: vorgemerkt lassen und später erneut versuchen
async function fehlschlag(p, meldung) {
  const versuche = (p.versand.versuche || 0) + 1;
  await versandAktualisieren(p.id, {
    status: 'ausstehend', fehler: meldung, versuche,
    naechster_versuch: new Date(Date.now() + wartezeitMs(versuche)).toISOString(),
  });
  return { status: 'wartet', meldung: `${meldung.replace(/[.!\s]+$/, '')}. Der Versand wird automatisch wiederholt.` };
}

let abarbeitenLaeuft = false;

/** Vorgemerkte Mails dieses Geräts verschicken (nach jedem Abgleich). */
export async function versandAbarbeiten() {
  if (abarbeitenLaeuft || !navigator.onLine) return;
  abarbeitenLaeuft = true;
  try {
    const k = await DB.einstellung('cloud', null);
    if (!k?.token) return;
    const jetzt = new Date().toISOString();
    const offen = (await DB.protokolle.alle()).filter(p =>
      p.status === 'abgeschlossen' && p.versand?.status === 'ausstehend' && p.versand.email
      && (!p.versand.geraet || p.versand.geraet === k.geraet)
      && (!p.versand.naechster_versuch || p.versand.naechster_versuch <= jetzt));
    for (const p of offen) {
      const r = await senden(p.id);
      if (r.status === 'gesendet') document.dispatchEvent(new CustomEvent('versand-erfolg', { detail: { id: p.id, meldung: r.meldung } }));
    }
  } finally {
    abarbeitenLaeuft = false;
  }
}

/** Kurzer Stand für die Anzeige. */
export function versandText(p) {
  const v = p.versand;
  if (!v?.email || !v.status) return null;
  if (v.status === 'gesendet') return { art: 'ok', text: `Bericht per E-Mail an ${v.email} gesendet am ${formatDatum(v.gesendet_am)}` };
  if (v.status === 'fehler') return { art: 'fehler', text: `Versand an ${v.email} fehlgeschlagen: ${v.fehler || 'unbekannter Fehler'}` };
  return { art: 'warten', text: `Bericht an ${v.email} wird gesendet, sobald möglich${v.fehler ? ` (${v.fehler})` : ''}` };
}
