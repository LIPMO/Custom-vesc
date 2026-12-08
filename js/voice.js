// Annonces vocales : synthèse native d'Android dans l'APK, Web Speech dans le navigateur.
let nativeSpeak = null;
let lastText = '';
let lastAt = 0;

export function setNativeSpeaker(fn) { nativeSpeak = fn; }

export function voiceSupported() {
  return !!nativeSpeak || (typeof window !== 'undefined' && 'speechSynthesis' in window);
}

/** Lit un texte en français. flush : coupe l'annonce en cours (alertes urgentes). */
export function speak(text, { flush = false } = {}) {
  if (!text) return;
  const now = Date.now();
  if (text === lastText && now - lastAt < 3000) return; // pas de répétition immédiate
  lastText = text;
  lastAt = now;
  if (nativeSpeak) {
    nativeSpeak(text, flush);
    return;
  }
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
  if (!synth) return;
  if (flush) synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'fr-FR';
  const fr = synth.getVoices().find((v) => /^fr/i.test(v.lang));
  if (fr) u.voice = fr;
  synth.speak(u);
}

/** Nombre lisible à voix haute : 4.25 → « 4,3 ». */
export function sayNumber(v, digits = 1) {
  return Number(v).toFixed(digits).replace('.', ',').replace(/,0+$/, '');
}

/** Annonceur : ne parle que si les annonces (et la catégorie) sont activées. */
export class Voice {
  constructor(store) {
    this.store = store;
    this.lastBatteryStep = null;
  }

  say(category, text, opts) {
    const v = this.store.settings.voice;
    if (!v.enabled || (category && v[category] === false)) return;
    speak(text, opts);
  }

  /** Annonce la batterie à chaque palier de 10 % en descente. */
  battery(pct) {
    if (pct == null) return;
    const step = Math.floor(pct / 10) * 10;
    if (this.lastBatteryStep == null) {
      this.lastBatteryStep = step;
    } else if (step < this.lastBatteryStep) {
      this.lastBatteryStep = step;
      this.say('battery', `Batterie ${step} pour cent`);
    } else if (pct >= this.lastBatteryStep + 13) {
      this.lastBatteryStep = step; // en charge : marge pour ne pas répéter autour d'un palier
    }
  }
}
