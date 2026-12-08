import * as THREE from 'three';
import { DESK_WIDTH, DESK_DEPTH } from './arena.js';

/**
 * Smart AI shot & tactical power selector supporting Easy, Normal, and Hard difficulties
 * for 1v1, 2v2, and 3v3 battles on the 56x80 school desk arena.
 */
export function computeCpuShot(
  cpuPen,
  enemyPensOrSingle,
  cpuPowerState,
  allyPens = [],
  difficulty = 'normal',
) {
  const cpuPos = cpuPen.body.position;
  const cds = cpuPowerState?.cooldowns ?? {};
  const diff = difficulty === 'easy' || difficulty === 'hard' ? difficulty : 'normal';

  const enemies = Array.isArray(enemyPensOrSingle)
    ? enemyPensOrSingle.filter((p) => p && !p.eliminated && p.isOnDesk())
    : enemyPensOrSingle
      ? [enemyPensOrSingle]
      : [];

  if (enemies.length === 0) {
    return {
      dir: new THREE.Vector3(0, 0, 1),
      powerRatio: 0.38,
      strikeOffsetZ: 0,
      anchorWorld: cpuPen.root.position.clone(),
      chosenPower: null,
    };
  }

  // Score enemy targets based on difficulty intelligence
  let targetPen = enemies[0];
  if (diff === 'easy' && enemies.length > 1 && Math.random() < 0.45) {
    targetPen = enemies[Math.floor(Math.random() * enemies.length)];
  } else {
    let bestScore = -Infinity;
    const edgeBonusWeight = diff === 'hard' ? 4.5 : 3.0;
    for (const e of enemies) {
      const ep = e.body.position;
      const dist = Math.hypot(ep.x - cpuPos.x, ep.z - cpuPos.z);
      const edgeScore =
        Math.max(0, Math.abs(ep.x) - (DESK_WIDTH / 2 - 8.5)) +
        Math.max(0, Math.abs(ep.z) - (DESK_DEPTH / 2 - 11.5));
      const shieldedPenalty = e.powerState?.shieldActiveForEnemyTurn ? (diff === 'easy' ? -8 : -40) : 0;
      const score = edgeScore * edgeBonusWeight - dist * 0.35 + shieldedPenalty;
      if (score > bestScore) {
        bestScore = score;
        targetPen = e;
      }
    }
  }

  const targetPos = targetPen.body.position;
  const targetIsShielded = Boolean(targetPen.powerState?.shieldActiveForEnemyTurn);

  const cpuNearEdge =
    Math.abs(cpuPos.x) > DESK_WIDTH / 2 - 6.0 || Math.abs(cpuPos.z) > DESK_DEPTH / 2 - 7.5;
  const targetNearEdge =
    Math.abs(targetPos.x) > DESK_WIDTH / 2 - 8.5 || Math.abs(targetPos.z) > DESK_DEPTH / 2 - 10.5;

  let chosenPower = null;
  const sigPower = cpuPen.signaturePower ?? 'lightning';
  const powerChanceScale = diff === 'easy' ? 0.35 : diff === 'hard' ? 0.96 : 0.72;
  const isReady = (id) => (cds[id] ?? 0) === 0;

  if (targetIsShielded && diff !== 'easy') {
    if (isReady('shield') && Math.random() < powerChanceScale) {
      chosenPower = 'shield';
    }
    const centerDir = new THREE.Vector3(-cpuPos.x, 0, -cpuPos.z);
    const centerDist = centerDir.length();
    if (centerDist > 1.2) centerDir.normalize();
    else centerDir.set(0, 0, 1);

    const anchorWorld = new THREE.Vector3(0, 0, 0);
    cpuPen.root.localToWorld(anchorWorld);
    anchorWorld.y = 0.28;

    return {
      dir: centerDir,
      powerRatio: THREE.MathUtils.clamp(centerDist * 0.024, 0.25, 0.6),
      strikeOffsetZ: 0,
      anchorWorld,
      chosenPower,
    };
  }

  // Aim slightly toward nearest edge of the rival to push them diagonally outward
  const edgeBiasX = Math.sign(targetPos.x) * (diff === 'hard' ? 0.45 : 0.18);
  const edgeBiasZ = Math.sign(targetPos.z) * (diff === 'hard' ? 0.52 : 0.2);

  const aimTarget = new THREE.Vector3(
    targetPos.x - edgeBiasX * 0.3,
    0,
    targetPos.z - edgeBiasZ * 0.3,
  );

  const dir = new THREE.Vector3(aimTarget.x - cpuPos.x, 0, aimTarget.z - cpuPos.z);
  const dist = dir.length();
  if (dist < 0.001) {
    dir.set(0, 0, 1);
  } else {
    dir.normalize();
  }

  // Steer around teammates in line of fire (Normal & Hard)
  if (diff !== 'easy') {
    for (const ally of allyPens) {
      if (!ally || ally === cpuPen || ally.eliminated || !ally.isOnDesk()) continue;
      const ax = ally.body.position.x - cpuPos.x;
      const az = ally.body.position.z - cpuPos.z;
      const proj = ax * dir.x + az * dir.z;
      if (proj > 1.5 && proj < dist - 1.0) {
        const side = ax * -dir.z + az * dir.x;
        if (Math.abs(side) < 2.1) {
          dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), side >= 0 ? -0.18 : 0.18);
          break;
        }
      }
    }
  }

  const maxJitter = diff === 'easy' ? 0.26 : diff === 'hard' ? 0.024 : 0.095;
  const jitter = (Math.random() - 0.5) * maxJitter * 2;
  dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), jitter);

  // Every pen can access all 5 powers tactically when off cooldown (preferring its signature first)
  if (isReady(sigPower) && Math.random() < powerChanceScale * 0.72) {
    chosenPower = sigPower;
  } else if (isReady('shield') && cpuNearEdge && Math.random() < powerChanceScale * 0.78) {
    chosenPower = 'shield';
  } else if (isReady('shockwave') && dist < 11.0 && Math.random() < powerChanceScale * 0.85) {
    chosenPower = 'shockwave';
  } else if (isReady('clone') && dist > 11.5 && Math.random() < powerChanceScale * 0.75) {
    chosenPower = 'clone';
  } else if (isReady('strength') && targetNearEdge && Math.random() < powerChanceScale * 0.85) {
    chosenPower = 'strength';
  } else if (isReady('lightning') && dist > 15.0 && Math.random() < powerChanceScale * 0.82) {
    chosenPower = 'lightning';
  }

  const spinChance = diff === 'hard' ? 0.65 : diff === 'normal' ? 0.45 : 0.2;
  const useSpin = chosenPower !== 'lightning' && dist < 24.0 && Math.random() < spinChance;
  const strikeOffsetZ = useSpin ? (Math.random() < 0.5 ? 1.05 : -1.05) : (Math.random() - 0.5) * 0.25;

  // Distance calibration for rougher 56x80 wooden desk and calm launch speed
  const powerJitter = (Math.random() - 0.5) * (diff === 'easy' ? 0.16 : diff === 'hard' ? 0.03 : 0.08);
  let powerRatio = THREE.MathUtils.clamp(0.32 + dist * 0.029 + powerJitter, 0.34, diff === 'hard' ? 0.98 : 0.92);

  if (chosenPower === 'lightning') {
    powerRatio = THREE.MathUtils.clamp(powerRatio * 0.78, 0.36, 0.84);
  } else if (chosenPower === 'shockwave') {
    powerRatio = THREE.MathUtils.clamp(0.32 + dist * 0.024, 0.34, 0.86);
  } else if (chosenPower === 'clone') {
    powerRatio = THREE.MathUtils.clamp(0.36 + dist * 0.025, 0.38, 0.88);
  } else if (diff === 'easy') {
    powerRatio = Math.min(powerRatio, 0.8);
  }

  const projectedX = cpuPos.x + dir.x * 16.0;
  const projectedZ = cpuPos.z + dir.z * 16.0;
  if (Math.abs(projectedX) > DESK_WIDTH / 2 - 3.0 || Math.abs(projectedZ) > DESK_DEPTH / 2 - 3.0) {
    powerRatio = Math.min(powerRatio, diff === 'hard' ? 0.78 : 0.68);
  }

  const anchorWorld = new THREE.Vector3(0, 0, strikeOffsetZ);
  cpuPen.root.localToWorld(anchorWorld);
  anchorWorld.y = 0.28;

  return {
    dir,
    powerRatio,
    strikeOffsetZ,
    anchorWorld,
    chosenPower,
  };
}
