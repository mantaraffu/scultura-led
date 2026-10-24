// Luminosità e blackout voluti per l'opera. Li applica il VX400; se è spento o non risponde,
// il renderer fa da ripiego con softBrightness e softBlackout.
export function createDisplay({ vx400 = null, broadcast }) {
  const desired = { brightness: 1, blackout: false };
  let last = null;

  function soft() {
    // Il blackout passa sempre al renderer: nero resta nero, e copre un VX400 riavviato non ancora rilevato.
    if (vx400?.status().connected) return { softBrightness: 1, softBlackout: desired.blackout };
    return { softBrightness: desired.brightness, softBlackout: desired.blackout };
  }

  // Manda al renderer il ripiego solo quando cambia.
  function push(force = false) {
    const s = soft();
    if (!force && last && last.softBrightness === s.softBrightness && last.softBlackout === s.softBlackout) return;
    last = s;
    broadcast({ type: 'command', command: 'softBrightness', value: s.softBrightness });
    broadcast({ type: 'command', command: 'softBlackout', value: s.softBlackout });
  }

  return {
    async set({ brightness, blackout } = {}) {
      if (arguments[0] && Object.values(arguments[0]).includes(undefined)) throw new RangeError('manca il valore');
      if (brightness !== undefined && !Number.isFinite(brightness)) throw new RangeError('brightness: numero da 0 a 1');
      if (blackout !== undefined && typeof blackout !== 'boolean') throw new RangeError('blackout: true o false');
      const results = [];
      if (brightness !== undefined) {
        desired.brightness = Math.min(1, Math.max(0, brightness));
        results.push(await vx400?.setBrightness(desired.brightness));
      }
      if (blackout !== undefined) {
        desired.blackout = blackout;
        results.push(await vx400?.setMode(blackout ? 'blackout' : 'normal'));
      }
      // Sempre, senza dedup: i comandi soft grezzi possono aver cambiato il renderer.
      push(true);
      return { applied: !vx400 || results.every((r) => r === true) };
    },
    vx400Changed() {
      // A ogni connessione il driver riapplica tutto lo stato voluto.
      push();
    },
    soft,
    desired: () => ({ ...desired }),
  };
}
