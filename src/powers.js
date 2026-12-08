export const POWER_IDS = ['lightning', 'strength', 'clone', 'shield', 'shockwave'];

export const POWERS = {
  lightning: {
    id: 'lightning',
    key: 'Q',
    name: 'Lightning Speed',
    shortDesc: '50% Dash · Blue Nib Sparks',
    cooldownTurns: 2,
    accentHex: '#38bdf8',
    accentColor: 0x38bdf8,
  },
  strength: {
    id: 'strength',
    key: 'E',
    name: 'Super Strength',
    shortDesc: '2.1x Slam · Pebbles & Dust',
    cooldownTurns: 2,
    accentHex: '#fb923c',
    accentColor: 0xff5a1f,
  },
  clone: {
    id: 'clone',
    key: 'R',
    name: 'Teleport Clone',
    shortDesc: 'Dash + 1 Blue Clone',
    cooldownTurns: 3,
    accentHex: '#38bdf8',
    accentColor: 0x38bdf8,
  },
  shield: {
    id: 'shield',
    key: 'F',
    name: 'Anchor Shield',
    shortDesc: '50% Translucent Dome',
    cooldownTurns: 3,
    accentHex: '#34d399',
    accentColor: 0x10b981,
  },
  shockwave: {
    id: 'shockwave',
    key: 'Space',
    name: 'Shockwave',
    shortDesc: 'Half-Radius Ink Ripples',
    cooldownTurns: 2,
    accentHex: '#94a3b8',
    accentColor: 0xa855f7,
  },
};

export function createInitialPlayerPowerState() {
  return {
    selected: null, // 'lightning' | 'strength' | 'shockwave' | 'shield' | 'clone' | null
    cooldowns: {
      lightning: 0,
      strength: 0,
      shockwave: 0,
      shield: 0,
      clone: 0,
    },
    shieldActiveForEnemyTurn: false,
  };
}

export function getEffectiveCooldown(powerId, specialLv = 0) {
  const base = POWERS[powerId]?.cooldownTurns ?? 2;
  const reduction = (specialLv >= 2 ? 1 : 0) + (specialLv >= 5 ? 1 : 0);
  return Math.max(1, base - reduction);
}

export function tickPlayerCooldowns(playerState) {
  for (const id of POWER_IDS) {
    if (playerState.cooldowns[id] > 0) {
      playerState.cooldowns[id] -= 1;
    }
  }
}
