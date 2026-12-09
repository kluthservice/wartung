import { DB } from '../core/db.js';
import { esc, jetztIso } from '../core/util.js';
import { emailGueltig } from '../core/versand.js';
import { icon } from '../core/icons.js';
import { toast, bestaetigen, menue, dialog, eingabe } from '../core/ui.js';
import { setzeKopf, setzeKopfStatus } from '../core/shell.js';
import { navigiere } from '../core/router.js';
import { KERN_STAMMDATEN, neueAnlage, anlagenTitel, vorlageKopie, vorlageAnwenden } from '../core/model.js';
import { holeVorlage } from '../vorlagen/vorlagen.js';
import { exportAnlage } from '../io/austausch.js';
import { vorlageWaehlen } from './anlagen.js';
import { pruefplanEditor } from './pruefplan-editor.js';
import { stammdatenFeld, bindeFormular, stammdatenGruppenEditor } from './stammdaten-editor.js';

let anlage = null;
let istNeu = false;
let geaendert = false;
let tab = 'stammdaten';
let neuZeichnen = () => {};

async function vorlageWechseln() {
  const vorlage = await vorlageWaehlen('Vorlage wechseln',
    'Welche Vorlage soll auf diese Anlage angewendet werden?', anlage.vorlageId);
  if (!vorlage) return;
  const protokolle = istNeu ? [] : await DB.protokolle.vonAnlage(anlage.id);
  const fertig = protokolle.filter(p => p.status === 'abgeschlossen').length;
  const entwuerfe = protokolle.length - fertig;
  const wahl = await dialog({
    titel: `„${vorlage.name}“ anwenden`,
    inhalt: `
      <p class="dlg-text"><strong>Ergänzen:</strong> Der bisherige Prüfplan bleibt, Abschnitte der Vorlage, die noch fehlen, werden angehängt.</p>
      <p class="dlg-text"><strong>Ersetzen:</strong> Der Prüfplan wird durch den der Vorlage ersetzt.</p>
      <p class="dlg-text">Stammdaten-Felder werden in beiden Fällen nur ergänzt, eingetragene Werte bleiben erhalten.</p>
      ${protokolle.length ? `<div class="vm-box">
        ${fertig ? `<p>${fertig} abgeschlossene${fertig === 1 ? 's' : ''} Protokoll${fertig === 1 ? '' : 'e'} bleib${fertig === 1 ? 't' : 'en'} unverändert.</p>` : ''}
        ${entwuerfe ? `<p>${entwuerfe} Entw${entwuerfe === 1 ? 'urf wird' : 'ürfe werden'} beim Öffnen an den neuen Prüfplan angepasst – Werte gleicher Prüfpunkte bleiben, entfallene werden ausgeblendet.</p>` : ''}
        <p>Vorwerte der letzten Wartung erscheinen nur bei Prüfpunkten, die es vorher schon gab.</p>
      </div>` : ''}
      <p class="dlg-text">Wirksam erst nach „Speichern“.</p>`,
    aktionen: [
      { label: 'Abbrechen', wert: null },
      { label: 'Ersetzen', wert: 'ersetzen', art: 'danger-leise' },
      { label: 'Ergänzen', wert: 'ergaenzen', art: 'primary' },
    ],
  });
  if (!wahl) return;
  const hinzu = vorlageAnwenden(anlage, vorlage, wahl);
  neuZeichnen();
  markiere();
  const eyebrow = document.querySelector('.kopf-titel .eyebrow');
  if (eyebrow) eyebrow.textContent = `Anlage · ${anlage.vorlageName}`;
  toast(wahl === 'ersetzen' ? 'Prüfplan ersetzt – bitte prüfen und speichern'
    : `${hinzu} Abschnitt${hinzu === 1 ? '' : 'e'} ergänzt – bitte prüfen und speichern`);
  wechsleTab('plan');
}

function markiere() {
  if (geaendert) return;
  geaendert = true;
  setzeKopfStatus('<span class="status-punkt status-ungespeichert">Nicht gespeichert</span>');
}

async function speichern() {
  if (!anlage.stammdaten.kommission.trim()) {
    toast('Bitte eine Kommission / Anlagen-Nr. eingeben', 'error');
    wechsleTab('stammdaten');
    document.querySelector('[data-a="stammdaten.kommission"]')?.focus();
    return false;
  }
  const mail = (anlage.kontakt?.email || '').trim();
  if (mail && !emailGueltig(mail)) {
    toast('Die E-Mail-Adresse des Ansprechpartners ist ungültig – bitte korrigieren oder leer lassen.', 'error', 5000);
    wechsleTab('stammdaten');
    document.querySelector('[data-a="kontakt.email"]')?.focus();
    return false;
  }
  if (anlage.kontakt) anlage.kontakt.email = mail;
  anlage.geaendert_am = jetztIso();
  await DB.anlagen.speichere(anlage);
  geaendert = false;
  setzeKopfStatus('<span class="status-punkt status-ok">Gespeichert</span>');
  toast('Anlage gespeichert', 'success');
  if (istNeu) {
    istNeu = false;
    navigiere(`/anlage/${anlage.id}`, { ersetzen: true });
  }
  return true;
}

function wechsleTab(neu) {
  tab = neu;
  document.querySelectorAll('.tabs [data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === neu));
  document.querySelectorAll('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== neu; });
}

function stammdatenHtml() {
  const s = anlage.stammdaten;
  return `
    <section class="karte">
      <h2 class="karte-titel">Allgemein</h2>
      <div class="feldraster">
        ${KERN_STAMMDATEN.map(f => `
          <label class="feld"><span class="feld-label">${esc(f.label)}${f.pflicht ? ' *' : ''}</span>
            <input class="inp ${f.id === 'kommission' ? 'inp-mono' : ''}" type="text" data-a="stammdaten.${f.id}" value="${esc(s[f.id])}" placeholder="${esc(f.platzhalter || '')}"></label>`).join('')}
      </div>
    </section>
    ${anlage.zusatzFelder.filter(g => g.felder.length).map(g => `
      <section class="karte">
        <h2 class="karte-titel">${esc(g.titel)}${g.intern ? ' <span class="tag tag-leise">intern</span>' : ''}</h2>
        <div class="feldraster">${g.felder.map(f => stammdatenFeld(f, anlage.zusatz[f.id], `zusatz.${f.id}`)).join('')}</div>
      </section>`).join('')}
    <section class="karte">
      <h2 class="karte-titel">Ansprechpartner beim Kunden</h2>
      <div class="feldraster">
        <label class="feld"><span class="feld-label">Name</span>
          <input class="inp" type="text" data-a="kontakt.name" value="${esc(anlage.kontakt?.name)}" placeholder="z. B. Herr Muster"></label>
        <label class="feld"><span class="feld-label">Telefon</span>
          <input class="inp" type="tel" inputmode="tel" data-a="kontakt.telefon" value="${esc(anlage.kontakt?.telefon)}"></label>
        <label class="feld feld-voll"><span class="feld-label">E-Mail für Wartungsberichte</span>
          <input class="inp" type="email" inputmode="email" autocomplete="off" autocapitalize="off" spellcheck="false"
            data-a="kontakt.email" value="${esc(anlage.kontakt?.email)}" placeholder="kunde@beispiel.de">
          <span class="feld-hinweis">Wird im Protokoll beim Abschluss vorausgefüllt. Trägt der Kunde dort eine andere Adresse ein, wird sie hier übernommen.</span></label>
      </div>
    </section>
    <section class="karte">
      <h2 class="karte-titel">Vertrag & Notizen</h2>
      <div class="feldraster">
        <label class="check feld-check"><input type="checkbox" data-a="vertrag.aktiv" ${anlage.vertrag?.aktiv ? 'checked' : ''}><span>Wartungsvertrag vorhanden</span></label>
        <label class="feld"><span class="feld-label">Vertragsnummer</span>
          <input class="inp" type="text" data-a="vertrag.nummer" value="${esc(anlage.vertrag?.nummer)}"></label>
        <label class="feld feld-voll"><span class="feld-label">Notizen (intern)</span>
          <textarea class="inp" rows="3" data-a="notizen">${esc(anlage.notizen)}</textarea></label>
      </div>
    </section>
    <details class="karte karte-aufklapp">
      <summary><span>${icon('einstellungen')} Stammdaten-Felder anpassen</span></summary>
      <p class="hinweis">Zusätzliche Felder dieser Anlage. Änderungen gelten nur für diese Anlage – für alle künftigen Anlagen in der Vorlage ändern.</p>
      <div id="sd-editor"></div>
    </details>`;
}

export async function render(el, params, query) {
  geaendert = false;
  tab = 'stammdaten';
  if (params.id === 'neu') {
    const vorlage = await holeVorlage(query.vorlage || 'leer');
    if (!vorlage) throw new Error('Vorlage nicht gefunden');
    anlage = neueAnlage(vorlage);
    istNeu = true;
  } else {
    anlage = await DB.anlagen.hole(params.id);
    if (!anlage) throw new Error('Anlage nicht gefunden');
    istNeu = false;
  }
  anlage.kontakt ??= { name: '', telefon: '', email: '' };

  setzeKopf({
    titel: istNeu ? 'Neue Anlage' : anlagenTitel(anlage.stammdaten),
    eyebrow: `Anlage · ${anlage.vorlageName || 'ohne Vorlage'}`,
    zurueckZu: '/anlagen',
    status: istNeu ? '<span class="status-punkt status-ungespeichert">Neu</span>' : '',
    aktionen: [
      ...(istNeu ? [] : [{ id: 'mehr', label: 'Weitere Aktionen', icon: 'mehr', nurIcon: true }]),
      { id: 'speichern', label: 'Speichern', icon: 'check', art: 'primary' },
    ],
    onAktion: async (id, btn) => {
      if (id === 'speichern') return speichern();
      menue(btn, [
        { label: 'Neues Protokoll', icon: 'plus', aktion: async () => {
          if (geaendert && !await speichern()) return;
          navigiere(`/protokoll/neu?anlage=${encodeURIComponent(anlage.id)}`);
        } },
        { label: 'Blanko-Protokoll (PDF)', icon: 'pdf', aktion: async () => (await import('./bericht.js')).blankoErstellen(anlage) },
        { label: 'Vorlage wechseln …', icon: 'vorlage', aktion: vorlageWechseln },
        { label: 'Als Vorlage speichern', icon: 'vorlage', aktion: async () => {
          const name = await eingabe('Als Vorlage speichern', { label: 'Name der Vorlage', wert: anlagenTitel(anlage.stammdaten) });
          if (!name) return;
          await DB.vorlagen.speichere(vorlageKopie(anlage, name));
          toast(`Vorlage „${name}“ gespeichert`, 'success');
        } },
        { label: 'Exportieren', icon: 'export', aktion: async () => {
          if (geaendert && !await speichern()) return;
          toast(`Exportiert: ${await exportAnlage(anlage.id, { teilen: true })}`, 'success');
        } },
        '-',
        { label: 'Löschen', icon: 'loeschen', gefahr: true, aktion: async () => {
          if (!await bestaetigen(`„${anlagenTitel(anlage.stammdaten)}“ löschen?\nVorhandene Protokolle bleiben erhalten.`, { titel: 'Anlage löschen', ja: 'Löschen' })) return;
          await DB.anlagen.loesche(anlage.id);
          geaendert = false;
          toast('Anlage gelöscht');
          navigiere('/anlagen', { ersetzen: true });
        } },
      ]);
    },
  });

  el.innerHTML = `
    <div class="tabs" role="tablist">
      <button role="tab" data-tab="stammdaten" aria-selected="true">Stammdaten</button>
      <button role="tab" data-tab="plan" aria-selected="false">Prüfplan <span class="tab-zahl">${anlage.pruefplan.length}</span></button>
    </div>
    <div data-panel="stammdaten" id="panel-sd"></div>
    <div data-panel="plan" hidden>
      <p class="hinweis panel-hinweis">Aktivierte Abschnitte und Prüfpunkte erscheinen im Protokoll. Neue Protokolle übernehmen den Prüfplan; offene Entwürfe werden beim Öffnen aktualisiert.</p>
      <div id="panel-plan"></div>
    </div>
    <div class="fuss-aktionen">
      <button class="btn btn-primary btn-gross" id="unten-speichern">${icon('check')}Anlage speichern</button>
    </div>`;

  const sdPanel = el.querySelector('#panel-sd');
  const zeichneStammdaten = () => {
    sdPanel.innerHTML = stammdatenHtml();
    stammdatenGruppenEditor(sdPanel.querySelector('#sd-editor'), anlage.zusatzFelder, () => {
      markiere();
    });
    sdPanel.querySelector('.karte-aufklapp').addEventListener('toggle', e => {
      // Nach dem Bearbeiten der Felddefinitionen das Formular aktualisieren
      if (!e.target.open) zeichneStammdaten();
    });
  };
  zeichneStammdaten();
  bindeFormular(sdPanel, anlage, (pfad) => {
    markiere();
    if (pfad === 'stammdaten.kommission' || pfad === 'stammdaten.bezeichnung') {
      document.querySelector('.kopf-titel h1').textContent = anlagenTitel(anlage.stammdaten);
    }
  });
  const planEditor = pruefplanEditor(el.querySelector('#panel-plan'), anlage.pruefplan, () => {
    markiere();
    el.querySelector('.tab-zahl').textContent = anlage.pruefplan.length;
  });
  neuZeichnen = () => {
    zeichneStammdaten();
    planEditor.neuZeichnen();
    el.querySelector('.tab-zahl').textContent = anlage.pruefplan.length;
  };

  el.querySelectorAll('[data-tab]').forEach(b => { b.onclick = () => wechsleTab(b.dataset.tab); });
  el.querySelector('#unten-speichern').onclick = speichern;
  wechsleTab(query.tab || 'stammdaten');

  const tastatur = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); speichern(); }
  };
  document.addEventListener('keydown', tastatur);
  return () => document.removeEventListener('keydown', tastatur);
}

export const ungespeichert = () => geaendert || istNeu;

export async function verlassen() {
  if (!geaendert && !istNeu) return true;
  const wahl = await dialog({
    titel: 'Änderungen speichern?',
    inhalt: '<p class="dlg-text">Die Anlage hat ungespeicherte Änderungen.</p>',
    aktionen: [
      { label: 'Verwerfen', wert: 'verwerfen', art: 'danger-leise' },
      { label: 'Abbrechen', wert: null },
      { label: 'Speichern', wert: 'speichern', art: 'primary' },
    ],
  });
  if (wahl === 'verwerfen') { geaendert = false; istNeu = false; return true; }
  if (wahl === 'speichern') {
    const neu = istNeu;
    istNeu = false;
    const ok = await speichern();
    if (!ok) istNeu = neu;
    return ok;
  }
  return false;
}

