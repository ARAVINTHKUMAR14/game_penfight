import { POWER_IDS } from './powers.js';
import { STARTER_PEN_ID, PEN_TYPE_MAP, getPenTypeById } from './pensCatalog.js';

const PROGRESSION_STORAGE_KEY = 'penfight3d_progression_v1';

export const MAX_UPGRADE_LEVEL = 5;

export const UPGRADE_DEFS = {
  powerLv: {
    id: 'powerLv',
    name: 'Velocity Core',
    desc: '+5% launch speed & impact force per level',
    perLevelLabel: '+5% Force',
  },
  spinLv: {
    id: 'spinLv',
    name: 'Gyro Grip',
    desc: '+12% tip/tail rotational spin torque per level',
    perLevelLabel: '+12% Spin',
  },
  specialLv: {
    id: 'specialLv',
    name: 'Ink Capacitor',
    desc: '+10% Shockwave & Clone strength · -1 CD at Lv 2 & Lv 5',
    perLevelLabel: '+10% Special',
  },
};

export const UPGRADE_KEYS = ['powerLv', 'spinLv', 'specialLv'];

export function xpNeededForLevel(level) {
  const safeLv = Math.max(1, Math.floor(level));
  return 100 + (safeLv - 1) * 80;
}

export function getUpgradeBonuses(upgrades = {}) {
  const safe = upgrades ?? {};
  const powerLv = Math.min(MAX_UPGRADE_LEVEL, Math.max(0, Number(safe.powerLv) || 0));
  const spinLv = Math.min(MAX_UPGRADE_LEVEL, Math.max(0, Number(safe.spinLv) || 0));
  const specialLv = Math.min(MAX_UPGRADE_LEVEL, Math.max(0, Number(safe.specialLv) || 0));

  return {
    powerLv,
    spinLv,
    specialLv,
    forceMult: 1 + powerLv * 0.05,
    spinMult: 1 + spinLv * 0.12,
    specialMult: 1 + specialLv * 0.1,
  };
}

function sanitizeProgressionState(raw) {
  const level = Math.max(1, Math.min(99, Math.floor(Number(raw?.level) || 1)));
  const xp = Math.max(0, Math.floor(Number(raw?.xp) || 0));
  const up = raw?.upgrades ?? {};
  let powerLv = Math.min(MAX_UPGRADE_LEVEL, Math.max(0, Math.floor(Number(up.powerLv) || 0)));
  let spinLv = Math.min(MAX_UPGRADE_LEVEL, Math.max(0, Math.floor(Number(up.spinLv) || 0)));
  let specialLv = Math.min(MAX_UPGRADE_LEVEL, Math.max(0, Math.floor(Number(up.specialLv) || 0)));

  // Clamp total spent points cleanly to earned points (1 starter + 1 per level-up = level)
  while (powerLv + spinLv + specialLv > level) {
    if (specialLv > 0) specialLv -= 1;
    else if (spinLv > 0) spinLv -= 1;
    else if (powerLv > 0) powerLv -= 1;
  }

  const signaturePower = POWER_IDS.includes(raw?.signaturePower) ? raw.signaturePower : 'clone';
  const playerName =
    typeof raw?.playerName === 'string' && raw.playerName.trim()
      ? raw.playerName.trim().slice(0, 16)
      : 'Player 1';

  const ownedSet = new Set([STARTER_PEN_ID]);
  if (Array.isArray(raw?.ownedPenIds)) {
    for (const id of raw.ownedPenIds) {
      if (id && PEN_TYPE_MAP[id]) {
        ownedSet.add(id);
      }
    }
  }
  const ownedPenIds = [...ownedSet];
  const equippedPenId = ownedSet.has(raw?.equippedPenId) ? raw.equippedPenId : STARTER_PEN_ID;

  return {
    playerName,
    level,
    xp,
    upgrades: { powerLv, spinLv, specialLv },
    signaturePower,
    ownedPenIds,
    equippedPenId,
    matchesPlayed: Math.max(0, Math.floor(Number(raw?.matchesPlayed) || 0)),
    matchesWon: Math.max(0, Math.floor(Number(raw?.matchesWon) || 0)),
  };
}

export class ProgressionManager {
  constructor() {
    this.state = this._loadLocal();
  }

  _loadLocal() {
    try {
      const raw = localStorage.getItem(PROGRESSION_STORAGE_KEY);
      if (raw) {
        return sanitizeProgressionState(JSON.parse(raw));
      }
    } catch {
      // Ignore storage read errors
    }
    return sanitizeProgressionState(null);
  }

  _saveLocal() {
    try {
      localStorage.setItem(PROGRESSION_STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore storage write errors
    }
  }

  async syncFromPatch() {
    try {
      if (window.patch?.getPlayer) {
        const player = await window.patch.getPlayer();
        if (player?.name && this.state.playerName === 'Player 1') {
          this.state.playerName = String(player.name).trim().slice(0, 16) || 'Player 1';
        }
      }
      if (window.patch?.saves?.get) {
        const cloud = await window.patch.saves.get('penfight_progress');
        if (cloud) {
          const cloudOwned = Array.isArray(cloud.ownedPenIds) ? cloud.ownedPenIds : [];
          const mergedOwned = [...new Set([...this.state.ownedPenIds, ...cloudOwned])];
          const shouldTakeCloudStats =
            cloud.level > this.state.level ||
            (cloud.level === this.state.level && cloud.xp > this.state.xp);
          if (shouldTakeCloudStats) {
            this.state = sanitizeProgressionState({ ...cloud, ownedPenIds: mergedOwned });
            this._saveLocal();
          } else if (mergedOwned.length > this.state.ownedPenIds.length) {
            this.state = sanitizeProgressionState({ ...this.state, ownedPenIds: mergedOwned });
            this._saveLocal();
          }
        }
      }
    } catch {
      // Guest user or offline: localStorage remains authoritative without errors
    }
  }

  async _syncToPatch() {
    try {
      if (!window.patch?.saves?.update) return;
      const snapshot = this.getState();
      await window.patch.saves.update('penfight_progress', () => snapshot);
    } catch {
      // Guest user or offline
    }
  }

  persist() {
    this._saveLocal();
    void this._syncToPatch();
  }

  getState() {
    return {
      ...this.state,
      upgrades: { ...this.state.upgrades },
      xpToNext: xpNeededForLevel(this.state.level),
      spentPoints: this.getSpentPoints(),
      availablePoints: this.getAvailablePoints(),
      bonuses: this.getBonuses(),
    };
  }

  getSpentPoints() {
    const u = this.state.upgrades;
    return u.powerLv + u.spinLv + u.specialLv;
  }

  getAvailablePoints() {
    // Players earn 1 Upgrade Point per Level (including Lv 1 starter point)
    return Math.max(0, this.state.level - this.getSpentPoints());
  }

  getBonuses() {
    return getUpgradeBonuses(this.state.upgrades);
  }

  awardXp(amount) {
    const gained = Math.max(0, Math.round(amount));
    if (gained <= 0) {
      return { xpGained: 0, leveledUp: false, oldLevel: this.state.level, newLevel: this.state.level };
    }

    const oldLevel = this.state.level;
    this.state.xp += gained;

    let needed = xpNeededForLevel(this.state.level);
    while (this.state.xp >= needed && this.state.level < 99) {
      this.state.xp -= needed;
      this.state.level += 1;
      needed = xpNeededForLevel(this.state.level);
    }

    this.persist();
    return {
      xpGained: gained,
      leveledUp: this.state.level > oldLevel,
      oldLevel,
      newLevel: this.state.level,
      availablePoints: this.getAvailablePoints(),
    };
  }

  recordMatchResult(won) {
    this.state.matchesPlayed += 1;
    if (won) {
      this.state.matchesWon += 1;
    }
    return this.awardXp(won ? 120 : 45);
  }

  upgradeStat(statKey) {
    if (!UPGRADE_KEYS.includes(statKey)) return false;
    if (this.getAvailablePoints() <= 0) return false;
    if (this.state.upgrades[statKey] >= MAX_UPGRADE_LEVEL) return false;

    this.state.upgrades[statKey] += 1;
    this.persist();
    return true;
  }

  resetUpgrades() {
    this.state.upgrades = { powerLv: 0, spinLv: 0, specialLv: 0 };
    this.persist();
  }

  setSignaturePower(powerId) {
    if (!POWER_IDS.includes(powerId)) return false;
    this.state.signaturePower = powerId;
    this.persist();
    return true;
  }

  setPlayerName(name) {
    const cleaned = String(name ?? '').trim().slice(0, 16);
    this.state.playerName = cleaned || 'Player 1';
    this.persist();
  }

  getOwnedPenIds() {
    return [...this.state.ownedPenIds];
  }

  isPenOwned(penTypeId) {
    return this.state.ownedPenIds.includes(penTypeId);
  }

  getEquippedPenType() {
    return getPenTypeById(this.state.equippedPenId);
  }

  equipPen(penTypeId) {
    if (!PEN_TYPE_MAP[penTypeId] || !this.state.ownedPenIds.includes(penTypeId)) {
      return false;
    }
    this.state.equippedPenId = penTypeId;
    const penType = getPenTypeById(penTypeId);
    if (penTypeId !== STARTER_PEN_ID && penType?.abilityId && POWER_IDS.includes(penType.abilityId)) {
      this.state.signaturePower = penType.abilityId;
    }
    this.persist();
    return true;
  }

  unlockPens(penIds = []) {
    const newlyUnlocked = [];
    for (const id of penIds) {
      if (id && PEN_TYPE_MAP[id] && !this.state.ownedPenIds.includes(id)) {
        this.state.ownedPenIds.push(id);
        newlyUnlocked.push(getPenTypeById(id));
      }
    }
    if (newlyUnlocked.length > 0) {
      this.persist();
    }
    return newlyUnlocked;
  }

  getOnlineProfile() {
    return {
      name: this.state.playerName,
      level: this.state.level,
      upgrades: { ...this.state.upgrades },
      signaturePower: this.state.signaturePower,
      equippedPenId: this.state.equippedPenId,
    };
  }
}
