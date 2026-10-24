// Luminosità e blackout voluti per l'opera. Li applica il VX400; se è spento o non risponde,
// il renderer fa da ripiego con softBrightness e softBlackout.
export function createDisplay({ vx400 = null, broadcast }) {
  const desired = { brightness: 1, blackout: false };
  let last = null;

  function soft() {
    if (vx400?.status().connected) return { softBrightness: 1, softBlackout: false };
    return { softBrightness: desired.brightness, softBlackout: desired.blackout };
  }

  // Manda al renderer il ripiego solo quando cambia.
  function push() {
    const s = soft();
    if (last && last.softBrightness === s.softBrightness && last.softBlackout === s.softBlackout) return;
    last = s;
    broadcast({ type: 'command', command: 'softBrightness', value: s.softBrightness });
    broadcast({ type: 'command', command: 'softBlackout', value: s.softBlackout });
  }

  return {
    async set({ brightness, blackout } = {}) {
      if (brightness !== undefined && !Number.isFinite(brightness)) throw new RangeError('brightness: numero da 0 a 1');
      if (blackout !== undefined && typeof blackout !== 'boolean') throw new RangeError('blackout: true o false');
      if (brightness !== undefined) {
        desired.brightness = Math.min(1, Math.max(0, brightness));
        await vx400?.setBrightness(desired.brightness);
      }
      if (blackout !== undefined) {
        desired.blackout = blackout;
        await vx400?.setMode(blackout ? 'blackout' : 'normal');
      }
      push();
    },
    vx400Changed: push,
    soft,
    desired: () => ({ ...desired }),
  };
}
